package com.company.fashionpos.shared.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

class ApiExceptionHandlerTest {
  @RestController
  static class DisconnectedStreamController {
    @GetMapping(value = "/stream", produces = "text/event-stream")
    void stream(HttpServletResponse response) throws AsyncRequestNotUsableException {
      response.setContentType("text/event-stream");
      throw new AsyncRequestNotUsableException("Client disconnected");
    }
  }

  @Test
  void disconnectedEventStreamDoesNotTryToWriteAProblemJsonBody() throws Exception {
    var mvc = MockMvcBuilders.standaloneSetup(new DisconnectedStreamController())
        .setControllerAdvice(new ApiExceptionHandler()).build();
    mvc.perform(get("/stream")).andExpect(status().isOk()).andExpect(content().string(""));
  }
}
