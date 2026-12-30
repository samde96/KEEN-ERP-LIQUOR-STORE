package com.company.fashionpos.operations;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.company.fashionpos.branch.BranchService;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import org.junit.jupiter.api.Test;

class DailySalesSchedulerTest {
  @Test
  void startsWithFirstCutoffAtOrAfterActivationInBusinessTimeZone() {
    ZoneId zone = ZoneId.of("Africa/Nairobi");
    assertThat(DailySalesScheduler.firstEligibleDate(Instant.parse("2026-10-20T17:59:59Z"), zone))
        .isEqualTo(LocalDate.of(2026, 10, 20));
    assertThat(DailySalesScheduler.firstEligibleDate(Instant.parse("2026-10-20T18:00:00Z"), zone))
        .isEqualTo(LocalDate.of(2026, 10, 20));
    assertThat(DailySalesScheduler.firstEligibleDate(Instant.parse("2026-10-20T18:00:01Z"), zone))
        .isEqualTo(LocalDate.of(2026, 10, 21));
  }
  @Test
  void generationRejectsDatesBeforeTheCutoffUsingTheApplicationClock() {
    var jdbc = mock(JdbcTemplate.class);
    var preferences = mock(PosPreferencesService.class);
    UUID organization = UUID.randomUUID(), branch = UUID.randomUUID();
    LocalDate date = LocalDate.of(2026, 10, 20);
    when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<DailySalesReport>>any(),
        eq(organization), eq(branch), eq(date))).thenReturn(List.of());
    when(preferences.get(organization)).thenReturn(new PosPreferences(true, true, false,
        List.of(), 2880, 10, "Africa/Nairobi"));
    var service = new DailySalesService(jdbc, new ObjectMapper(), mock(BranchService.class), preferences,
        Clock.fixed(Instant.parse("2026-10-20T17:59:59Z"), ZoneOffset.UTC));
    assertThatThrownBy(() -> service.generate(organization, branch, date))
        .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("after 9:00 PM");
  }

  @Test
  void manualGenerationRejectsNonShopLocations() {
    var jdbc = mock(JdbcTemplate.class);
    UUID organization = UUID.randomUUID(), branch = UUID.randomUUID();
    var user = new AuthenticatedUser(UUID.randomUUID(), "admin@example.test", "Admin", organization,
        Set.of(), Set.of("ADMIN"), Set.of("Admin"), Set.of("admin:manage"));
    when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(branch), eq(organization))).thenReturn(0);
    var service = new DailySalesService(jdbc, new ObjectMapper(), mock(BranchService.class),
        mock(PosPreferencesService.class), Clock.systemUTC());
    assertThatThrownBy(() -> service.generateForUser(user, branch, LocalDate.of(2026, 1, 1)))
        .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("active shop");
  }

}
