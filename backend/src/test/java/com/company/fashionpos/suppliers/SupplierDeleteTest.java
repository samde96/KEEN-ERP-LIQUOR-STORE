package com.company.fashionpos.suppliers;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.company.fashionpos.organization.OrganizationRepository;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import jakarta.persistence.EntityNotFoundException;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.web.server.ResponseStatusException;

class SupplierDeleteTest {
  @Test
  void deletesOnlyUnlinkedSuppliersInTheUsersOrganization() {
    var repository = mock(SupplierRepository.class);
    var service = new SupplierService(repository, mock(OrganizationRepository.class));
    var org = UUID.randomUUID();
    var id = UUID.randomUUID();
    var user = new AuthenticatedUser(UUID.randomUUID(), "a@test.local", "Admin", org,
        Set.of(), Set.of("ADMIN"), Set.of("Admin"), Set.of("admin:manage"));
    var supplier = mock(Supplier.class);
    when(repository.findWithinOrganization(id, org)).thenReturn(Optional.of(supplier));
    when(repository.hasLinkedRecords(id)).thenReturn(true);
    assertThatThrownBy(() -> service.delete(user, id)).isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("cannot be deleted");
    verify(repository, never()).delete(any());
    when(repository.hasLinkedRecords(id)).thenReturn(false);
    service.delete(user, id);
    verify(repository).delete(supplier);
    verify(repository).flush();
    assertThatThrownBy(() -> service.delete(user, UUID.randomUUID()))
        .isInstanceOf(EntityNotFoundException.class);
  }

  @Test
  void convertsConcurrentForeignKeyConflictToAConflictResponse() {
    var repository = mock(SupplierRepository.class);
    var service = new SupplierService(repository, mock(OrganizationRepository.class));
    var org = UUID.randomUUID();
    var id = UUID.randomUUID();
    var user = new AuthenticatedUser(UUID.randomUUID(), "a@test.local", "Admin", org,
        Set.of(), Set.of("ADMIN"), Set.of("Admin"), Set.of("admin:manage"));
    when(repository.findWithinOrganization(id, org)).thenReturn(Optional.of(mock(Supplier.class)));
    doThrow(new DataIntegrityViolationException("foreign key")).when(repository).flush();
    assertThatThrownBy(() -> service.delete(user, id)).isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("cannot be deleted");
  }
}
