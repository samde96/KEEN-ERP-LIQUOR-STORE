package com.company.fashionpos.mpesa;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.company.fashionpos.sales.*;
import com.company.fashionpos.catalog.*;
import com.company.fashionpos.inventory.*;
import java.util.Map;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
  "app.daily-summary.scheduler-enabled=false", "app.notifications.scheduler-enabled=false",
  "app.mpesa.scheduler-enabled=false", "app.security.admin-email=till-bootstrap@example.test",
  "app.security.admin-password=test-password-only", "app.mpesa.enabled=true", "app.mpesa.environment=sandbox",
  "app.mpesa.organization-id=4f9cfb38-5e04-40ae-8205-c1c0fea00001",
  "app.mpesa.consumer-key=test-key", "app.mpesa.consumer-secret=test-secret", "app.mpesa.passkey=test-passkey",
  "app.mpesa.shortcode=174379", "app.mpesa.party-b=174379", "app.mpesa.callback-base-url=https://payments.example.test",
  "app.mpesa.callback-secret=test-secret-at-least-32-characters-long", "app.mpesa.encryption-key=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  "app.mpesa.callback-allowed-ips=127.0.0.1", "app.mpesa.trusted-proxies=", "app.mpesa.c2b-enabled=true",
  "app.mpesa.c2b-branch-id=4f9cfb38-5e04-40ae-8205-c1c0fea00002", "app.mpesa.c2b-shortcode=174379",
  "app.mpesa.c2b-callback-token=test-callback-token-at-least-32-characters"
})
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named="FASHIONPOS_TEST_DB_URL", matches=".+")
class MpesaTillPaymentsIT {
  static final UUID ORG = UUID.fromString("4f9cfb38-5e04-40ae-8205-c1c0fea00001");
  static final UUID BRANCH = UUID.fromString("4f9cfb38-5e04-40ae-8205-c1c0fea00002");
  static final String TOKEN = "test-callback-token-at-least-32-characters";
  @DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", () -> System.getenv("FASHIONPOS_TEST_DB_URL"));
    registry.add("spring.datasource.username", () -> System.getenv("FASHIONPOS_TEST_DB_USERNAME"));
    registry.add("spring.datasource.password", () -> System.getenv("FASHIONPOS_TEST_DB_PASSWORD"));
  }
  @Autowired JdbcTemplate jdbc;
  @Autowired MpesaTillService till;
  @Autowired MpesaLedger ledger;
  @Autowired SaleService sales;
  @Autowired CatalogService catalog;
  @Autowired InventoryService inventory;
  @Autowired ObjectMapper json;
  @Autowired MockMvc http;
  UUID userId;
  AuthenticatedUser user;

  @BeforeEach void setup() {
    jdbc.update("insert into organizations(id,name,currency_code,time_zone,status) values (?,'Till test','KES','Africa/Nairobi','ACTIVE') on conflict do nothing", ORG);
    jdbc.update("insert into branches(id,organization_id,name,code,time_zone,status) values (?,?,'Shop','TILLTEST','Africa/Nairobi','ACTIVE') on conflict do nothing", BRANCH, ORG);
    userId = UUID.randomUUID();
    jdbc.update("insert into users(id,organization_id,email,display_name,status) values (?,?,?,'Operator','ACTIVE')", userId, ORG, userId+"@test.local");
    user = new AuthenticatedUser(userId,"operator@test.local","Operator",ORG,Set.of(BRANCH),Set.of("ADMIN"),Set.of("Admin"),Set.of("admin:manage", "pos:sell"));
  }
  String payload(String receipt, String amount) {
    return """
      {"TransactionType":"Buy Goods","TransID":"%s","TransTime":"20261230120000","TransAmount":"%s","BusinessShortCode":"174379","MSISDN":"2547 ***** 126"}
      """.formatted(receipt, amount);
  }
  UUID sale(String key) {
    UUID id=UUID.randomUUID();
    jdbc.update("insert into sales(id,organization_id,branch_id,sale_number,idempotency_key,subtotal_amount,discount_amount,tax_amount,total_amount,status) values (?,?,?,?,?,100,0,0,100,'COMPLETED')", id, ORG, BRANCH, UUID.randomUUID().toString().substring(0,20), key);
    return id;
  }
  SaleRequest saleRequest(String receipt, String amount) {
    return new SaleRequest(BRANCH,"",null,null,null,BigDecimal.ZERO,
        List.of(new SalePaymentRequest(PaymentMethod.MPESA,new BigDecimal(amount),receipt,null)),List.of());
  }
  @Test void callbackIsProtectedAndDuplicatesAreIdempotent() throws Exception {
    String code="TEST"+UUID.randomUUID().toString().replace("-", "").substring(0,10).toUpperCase();
    http.perform(post("/api/v1/payment-confirmation/invalid").contentType(MediaType.APPLICATION_JSON).content(payload(code,"100.00"))).andExpect(status().isForbidden());
    http.perform(post("/api/v1/payment-confirmation/"+TOKEN).with(request -> { request.setRemoteAddr("203.0.113.9"); return request; }).contentType(MediaType.APPLICATION_JSON).content(payload(code,"100.00"))).andExpect(status().isForbidden());
    http.perform(post("/api/v1/payment-confirmation/"+TOKEN).contentType(MediaType.APPLICATION_JSON).content(payload(code,"100.00"))).andExpect(status().isOk());
    http.perform(post("/api/v1/payment-confirmation/"+TOKEN).contentType(MediaType.APPLICATION_JSON).content(payload(code,"100.00"))).andExpect(status().isOk());
    assertThat(jdbc.queryForObject("select count(*) from mpesa_till_payments where receipt_number=?",Integer.class,code)).isEqualTo(1);
    assertThat(till.list(user,BRANCH,"")).anyMatch(row -> code.equals(row.get("receiptNumber")));
    assertThat(till.receive(json.readTree(payload(code,"101.00")))).isFalse();
    assertThat(till.list(user,BRANCH,code)).singleElement().satisfies(row -> assertThat(row.get("reviewRequired")).isEqualTo(true));
    assertThatThrownBy(() -> ledger.consume(user, UUID.randomUUID().toString(), saleRequest(code,"100"), sale(UUID.randomUUID().toString())))
        .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
  }
  @Test void paymentEventsRequireAuthenticationAndDisableProxyBuffering() throws Exception {
    http.perform(get("/api/v1/mpesa/till/events").param("branchId",BRANCH.toString()))
        .andExpect(status().isUnauthorized());
    http.perform(get("/api/v1/mpesa/till/events").param("branchId",BRANCH.toString())
        .with(user(userId + "@test.local").authorities(new SimpleGrantedAuthority("pos:sell"))))
        .andExpect(status().isOk()).andExpect(header().string("X-Accel-Buffering","no"))
        .andExpect(request().asyncStarted());
    http.perform(get("/api/v1/mpesa/till/events").param("branchId",UUID.randomUUID().toString())
        .with(user(userId + "@test.local").authorities(new SimpleGrantedAuthority("pos:sell"))))
        .andExpect(status().isNotFound());
  }

  @Test void equalAmountsAreNotInterchangeableAndOnlyOneCheckoutClaimsCode() throws Exception {
    String code="TEST"+UUID.randomUUID().toString().replace("-", "").substring(0,10).toUpperCase();
    String other="TEST"+UUID.randomUUID().toString().replace("-", "").substring(0,10).toUpperCase();
    till.receive(json.readTree(payload(code,"100")));
    till.receive(json.readTree(payload(other,"100")));
    UUID first=sale(UUID.randomUUID().toString()), second=sale(UUID.randomUUID().toString());
    assertThatThrownBy(() -> ledger.consume(user, UUID.randomUUID().toString(), saleRequest(code,"101"), first)).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
    ExecutorService pool=Executors.newFixedThreadPool(2);
    try {
      CountDownLatch start=new CountDownLatch(1);
      Callable<Boolean> a=() -> { start.await(); try { ledger.consume(user, UUID.randomUUID().toString(), saleRequest(code,"100"), first); return true; } catch (org.springframework.web.server.ResponseStatusException ex) { return false; } };
      Callable<Boolean> b=() -> { start.await(); try { ledger.consume(user, UUID.randomUUID().toString(), saleRequest(code,"100"), second); return true; } catch (org.springframework.web.server.ResponseStatusException ex) { return false; } };
      var fa=pool.submit(a); var fb=pool.submit(b); start.countDown();
      assertThat(List.of(fa.get(10,TimeUnit.SECONDS),fb.get(10,TimeUnit.SECONDS))).containsExactlyInAnyOrder(true,false);
    } finally { pool.shutdownNow(); }
    assertThat(jdbc.queryForObject("select count(*) from mpesa_till_payments where receipt_number=? and sale_id is null",Integer.class,other)).isEqualTo(1);
  }
  @Test void stkAndTillCannotConsumeTheSameReceipt() throws Exception {
    String code="TEST"+UUID.randomUUID().toString().replace("-", "").substring(0,10).toUpperCase();
    till.receive(json.readTree(payload(code,"100")));
    UUID first=sale(UUID.randomUUID().toString());
    ledger.consume(user,UUID.randomUUID().toString(),saleRequest(code,"100"),first);
    UUID tx=UUID.randomUUID();
    jdbc.update("""
        insert into mpesa_transactions(id,organization_id,branch_id,user_id,idempotency_key,request_hash,sale_hash,checkout_payload,
          provider_account,phone_ciphertext,phone_hash,phone_mask,amount,status,result_code)
        values (?,?,?,?,?,?,?,cast('{}' as jsonb),?,?,?,?,100,'PAID_UNCONFIRMED',0)
        """, tx, ORG, BRANCH, userId, UUID.randomUUID().toString(), "request", "sale", "provider", "encrypted", UUID.randomUUID().toString(), "***126");
    assertThatThrownBy(() -> ledger.manualReceipt(user,tx,code))
        .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
  }

  @Test void fullCheckoutLinksConfirmedPaymentAndKeepsRetryIdempotent() throws Exception {
    String code="TEST"+UUID.randomUUID().toString().replace("-", "").substring(0,10).toUpperCase();
    till.receive(json.readTree(payload(code,"100")));
    String suffix=UUID.randomUUID().toString().substring(0,8);
    var category=catalog.createCategory(user,new ProductCategoryRequest("Till category "+suffix,"T"+suffix,CatalogStatus.ACTIVE));
    UUID product=catalog.createProduct(user,new ProductRequest("Bottle", "SKU"+suffix, "BC"+suffix,
        category.id(), null, null, null, BigDecimal.valueOf(100), BigDecimal.valueOf(50), VatCategory.G,
        List.of(), List.of(), CatalogStatus.ACTIVE, ProductType.SIMPLE, null, Map.of(), 0)).id();
    inventory.addStock(user,new StockIntakeRequest(BRANCH,product,"Supplier","TEST",5,BigDecimal.valueOf(50),""));
    String key=UUID.randomUUID().toString();
    var checkout=new SaleRequest(BRANCH,"",null,null,null,BigDecimal.ZERO,
        List.of(new SalePaymentRequest(PaymentMethod.MPESA,BigDecimal.valueOf(100),code,null)),
        List.of(new SaleLineRequest(product,1)));
    var result=sales.createSale(user,key,checkout);
    assertThat(sales.createSale(user,key,checkout).id()).isEqualTo(result.id());
    assertThat(jdbc.queryForObject("select sale_id from mpesa_till_payments where receipt_number=?",UUID.class,code)).isEqualTo(result.id());
    assertThat(jdbc.queryForObject("select count(*) from payments where organization_id=? and reference=?",Integer.class,ORG,code)).isEqualTo(1);
    String secondKey=UUID.randomUUID().toString();
    assertThatThrownBy(() -> sales.createSale(user,secondKey,checkout))
        .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
    assertThat(jdbc.queryForObject("select count(*) from sales where organization_id=? and idempotency_key=?",Integer.class,ORG,key)).isEqualTo(1);
    assertThat(jdbc.queryForObject("select count(*) from sales where organization_id=? and idempotency_key=?",Integer.class,ORG,secondKey)).isZero();
    assertThatThrownBy(() -> ledger.requireManualCheckout(user, UUID.randomUUID().toString(), checkout))
        .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
  }

}
