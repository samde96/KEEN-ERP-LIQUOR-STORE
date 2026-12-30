package com.company.fashionpos.mpesa;

import com.company.fashionpos.shared.security.AuthenticatedUserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/mpesa")
public class MpesaController {
  private final MpesaService service;
  private final MpesaTillService till;
  private final MpesaEvents events;
  private final io.micrometer.core.instrument.MeterRegistry metrics;
  private final MpesaLedger ledger;
  private final MpesaCrypto crypto;
  private final MpesaProperties properties;
  private final AuthenticatedUserService users;
  private final ObjectMapper json;

  public MpesaController(
      MpesaService service,
      MpesaTillService till,
      MpesaEvents events,
      io.micrometer.core.instrument.MeterRegistry metrics,
      MpesaLedger ledger,
      MpesaCrypto crypto,
      MpesaProperties properties,
      AuthenticatedUserService users,
      ObjectMapper json) {
    this.service = service;
    this.till = till;
    this.events = events;
    this.metrics = metrics;
    this.ledger = ledger;
    this.crypto = crypto;
    this.properties = properties;
    this.users = users;
    this.json = json;
  }

  @GetMapping("/config")
  public Map<String, Boolean> config(Principal principal) {
    return Map.of("enabled", service.enabled(users.current(principal)));
  }

  @GetMapping("/till/config")
  public Map<String, Boolean> tillConfig(Principal principal) {
    return Map.of("enabled", till.available(users.current(principal)));
  }

  @GetMapping("/till/payments")
  public List<Map<String, Object>> tillPayments(@RequestParam UUID branchId, @RequestParam(defaultValue = "") String receipt, Principal principal) {
    return till.list(users.current(principal), branchId, receipt);
  }

  @GetMapping(value = "/till/events", produces = "text/event-stream")
  public ResponseEntity<org.springframework.web.servlet.mvc.method.annotation.SseEmitter> tillEvents(@RequestParam UUID branchId, Principal principal) {
    var user = users.current(principal);
    till.authorize(user, branchId);
    return ResponseEntity.ok().header("X-Accel-Buffering", "no")
        .cacheControl(org.springframework.http.CacheControl.noCache())
        .body(events.subscribe("till:" + user.organizationId() + ":" + branchId));
  }

  @GetMapping(value = "/transactions/{id}/events", produces = "text/event-stream")
  public ResponseEntity<org.springframework.web.servlet.mvc.method.annotation.SseEmitter> paymentEvents(@PathVariable UUID id, Principal principal) {
    ledger.get(users.current(principal), id);
    return ResponseEntity.ok().header("X-Accel-Buffering", "no")
        .cacheControl(org.springframework.http.CacheControl.noCache())
        .body(events.subscribe("payment:" + id));
  }

  @PostMapping("/stkpush")
  @ResponseStatus(HttpStatus.ACCEPTED)
  public MpesaDtos.Payment start(
      @RequestHeader("Idempotency-Key") String key,
      @Valid @RequestBody MpesaDtos.StartRequest request,
      Principal principal) {
    return service.start(users.current(principal), key, request);
  }

  @GetMapping("/transactions/{id}")
  public MpesaDtos.Payment get(@PathVariable UUID id, Principal principal) {
    return ledger.get(users.current(principal), id);
  }

  @PostMapping("/transactions/{id}/manual-receipt")
  public MpesaDtos.Payment manualReceipt(
      @PathVariable UUID id, @Valid @RequestBody MpesaDtos.ManualReceiptRequest request,
      Principal principal) {
    return ledger.manualReceipt(users.current(principal), id, request.receiptNumber());
  }

  @GetMapping("/transactions")
  public List<MpesaDtos.Payment> list(Principal principal) {
    return ledger.list(users.current(principal));
  }

  @GetMapping("/transactions/by-key/{key}")
  public MpesaDtos.Payment getByKey(@PathVariable String key, Principal principal) {
    return ledger.getByKey(users.current(principal), key);
  }

  @PostMapping(value = "/callback/{id}/{token}", consumes = "application/json")
  public ResponseEntity<?> callback(
      @PathVariable UUID id, @PathVariable String token, HttpServletRequest request)
      throws java.io.IOException {
    if (!properties.enabled() || !crypto.validCallbackToken(id, token))
      return ResponseEntity.status(403).build();
    byte[] body = request.getInputStream().readNBytes(32769);
    if (body.length > 32768) return ResponseEntity.status(413).build();
    try {
      var payload = json.readTree(body);
      if (payload == null || !payload.isObject()) return ResponseEntity.badRequest().build();
      long started = System.nanoTime();
      try { ledger.callback(id, payload, MpesaCrypto.sha256(new String(body, StandardCharsets.UTF_8))); }
      finally { metrics.timer("mpesa.callback.processing", "flow", "stk").record(System.nanoTime() - started, java.util.concurrent.TimeUnit.NANOSECONDS); }
      metrics.counter("mpesa.callback.processed", "flow", "stk", "outcome", "accepted").increment();
      events.notifyPayment(id);
      return ResponseEntity.ok(Map.of("ResultCode", 0, "ResultDesc", "Accepted"));
    } catch (com.fasterxml.jackson.core.JsonProcessingException
        | IllegalArgumentException invalid) {
      return ResponseEntity.badRequest().build();
    }
  }
}
