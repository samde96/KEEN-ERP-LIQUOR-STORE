package com.company.fashionpos.mpesa;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.company.fashionpos.branch.BranchService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

class MpesaTillServiceTest {
  JdbcTemplate jdbc;
  MpesaTillService service;
  final UUID organization = UUID.randomUUID();
  final UUID branch = UUID.randomUUID();
  final String token = "test-callback-token-at-least-32-characters";
  ObjectMapper json = new ObjectMapper();

  @BeforeEach void setup() {
    jdbc = mock(JdbcTemplate.class);
    MpesaProperties properties = mock(MpesaProperties.class);
    when(properties.enabled()).thenReturn(true);
    when(properties.organizationId()).thenReturn(organization);
    service = new MpesaTillService(jdbc, mock(BranchService.class), properties);
    ReflectionTestUtils.setField(service, "enabled", true);
    ReflectionTestUtils.setField(service, "branchId", branch.toString());
    ReflectionTestUtils.setField(service, "shortcode", "174379");
    ReflectionTestUtils.setField(service, "callbackToken", token);
    service.validateConfiguration();
  }

  @Test void requiresTheConfiguredToken() {
    assertThat(service.validToken(token)).isTrue();
    assertThat(service.validToken("wrong-token")).isFalse();
    assertThat(service.validToken(null)).isFalse();
  }

  @Test void rejectsInvalidAccountAndAmountBeforePersisting() throws Exception {
    var wrong = json.readTree("""
        {"TransID":"ABC1234567","BusinessShortCode":"999999","TransAmount":"100","TransTime":"20261230120000"}
        """);
    assertThatThrownBy(() -> service.receive(wrong)).isInstanceOf(IllegalArgumentException.class);
    var amount = json.readTree("""
        {"TransID":"ABC1234567","BusinessShortCode":"174379","TransAmount":"-1","TransTime":"20261230120000"}
        """);
    assertThatThrownBy(() -> service.receive(amount)).isInstanceOf(IllegalArgumentException.class);
    verifyNoInteractions(jdbc);
  }

  @Test void identicalRedeliveryIsAcceptedButConflictingValuesAreRejected() throws Exception {
    var payload = json.readTree("""
        {"TransID":"ABC1234567","BusinessShortCode":"174379","TransAmount":"100","TransTime":"20261230120000","MSISDN":"2547*****126"}
        """);
    when(jdbc.queryForObject(contains("from branches"), eq(Integer.class), any(), any())).thenReturn(1);
    when(jdbc.update(contains("insert into mpesa_till_payments"), any(Object[].class))).thenReturn(0);
    when(jdbc.queryForObject(contains("from mpesa_till_payments"), eq(Integer.class), any(Object[].class))).thenReturn(1, 0);
    assertThat(service.receive(payload)).isTrue();
    assertThat(service.receive(payload)).isFalse();
    verify(jdbc).update("update mpesa_till_payments set review_required=true where receipt_number=? and organization_id=? and branch_id=?", "ABC1234567", organization, branch);
  }
}
