package com.company.fashionpos.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.company.fashionpos.organization.Organization;
import com.company.fashionpos.organization.OrganizationRepository;
import com.company.fashionpos.shared.audit.AuditEventService;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import com.company.fashionpos.suppliers.SupplierRepository;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

class CatalogCategoryCodeTest {

  @Test
  void derivesCategoryCodeFromNameAndAddsSuffixWhenNeeded() {
    var categories = mock(ProductCategoryRepository.class);
    var organizations = mock(OrganizationRepository.class);
    var organizationId = UUID.randomUUID();
    var user =
        new AuthenticatedUser(
            UUID.randomUUID(),
            "owner@example.test",
            "Owner",
            organizationId,
            Set.of(),
            Set.of("ADMIN"),
            Set.of("Admin"),
            Set.of("admin:manage"));
    when(organizations.findById(organizationId)).thenReturn(Optional.of(mock(Organization.class)));
    when(categories.existsByCodeWithinOrganization(organizationId, "BEER-WINE")).thenReturn(true);
    when(categories.existsByCodeWithinOrganization(organizationId, "BEER-WINE-2")).thenReturn(false);
    when(categories.save(any(ProductCategory.class)))
        .thenAnswer(invocation -> invocation.getArgument(0));
    var service =
        new CatalogService(
            categories,
            mock(ProductRepository.class),
            organizations,
            mock(JdbcTemplate.class),
            mock(SupplierRepository.class),
            mock(AuditEventService.class));

    ProductCategoryResponse category =
        service.createCategory(user, new ProductCategoryRequest("Beer & Wine", null, null));

    assertThat(category.code()).isEqualTo("BEER-WINE-2");
  }

  @Test
  void refusesToDeleteCategoriesThatHaveProducts() {
    var categories = mock(ProductCategoryRepository.class);
    var products = mock(ProductRepository.class);
    var organizationId = UUID.randomUUID();
    var categoryId = UUID.randomUUID();
    var category = mock(ProductCategory.class);
    var user =
        new AuthenticatedUser(
            UUID.randomUUID(),
            "owner@example.test",
            "Owner",
            organizationId,
            Set.of(),
            Set.of("ADMIN"),
            Set.of("Admin"),
            Set.of("admin:manage"));
    when(categories.findWithinOrganization(categoryId, organizationId))
        .thenReturn(Optional.of(category));
    when(products.existsByCategoryWithinOrganization(categoryId, organizationId)).thenReturn(true);
    var service =
        new CatalogService(
            categories,
            products,
            mock(OrganizationRepository.class),
            mock(JdbcTemplate.class),
            mock(SupplierRepository.class),
            mock(AuditEventService.class));

    assertThatThrownBy(() -> service.deleteCategory(user, categoryId))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            exception -> assertThat(exception.getStatusCode().value()).isEqualTo(409));
    verify(categories, never()).delete(category);
  }
}
