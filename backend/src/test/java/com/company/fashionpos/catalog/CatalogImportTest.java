package com.company.fashionpos.catalog;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.company.fashionpos.organization.OrganizationRepository;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import com.company.fashionpos.suppliers.Supplier;
import com.company.fashionpos.suppliers.SupplierRepository;
import com.company.fashionpos.suppliers.SupplierStatus;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class CatalogImportTest {
  @Test
  void validatesSupplierAndCategoryAndReportsTheFailingRow() {
    var categories = mock(ProductCategoryRepository.class);
    var products = mock(ProductRepository.class);
    var suppliers = mock(SupplierRepository.class);
    var service = spy(new CatalogService(categories, products, mock(OrganizationRepository.class), mock(JdbcTemplate.class), suppliers, mock(com.company.fashionpos.shared.audit.AuditEventService.class)));
    UUID org = UUID.randomUUID(), categoryId = UUID.randomUUID(), supplierId = UUID.randomUUID();
    var user = new AuthenticatedUser(UUID.randomUUID(), "owner@example.test", "Owner", org,
        Set.of(), Set.of("ADMIN"), Set.of("Admin"), Set.of("admin:manage"));
    var category = mock(ProductCategory.class);
    when(category.getStatus()).thenReturn(CatalogStatus.ACTIVE);
    when(categories.findWithinOrganization(categoryId, org)).thenReturn(Optional.of(category));
    var supplier = mock(Supplier.class);
    when(supplier.getStatus()).thenReturn(SupplierStatus.ACTIVE);
    when(suppliers.findWithinOrganization(supplierId, org)).thenReturn(Optional.of(supplier));
    var product = new ProductRequest("Gin", "GIN-1", "", categoryId, "", "", "",
        BigDecimal.TEN, BigDecimal.ONE, VatCategory.A, List.of(), List.of(), CatalogStatus.ACTIVE,
        ProductType.SIMPLE, null, Map.of(), 0, supplierId);
    doThrow(new IllegalArgumentException("Product SKU is already used")).when(service).createProduct(user, product);
    assertThatThrownBy(() -> service.importProducts(user,
        new CatalogImportRequest(List.of(new CatalogImportRequest.Row(7, product)))))
        .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Row 7: Product SKU is already used");
    verify(products, never()).flush();
    when(supplier.getStatus()).thenReturn(SupplierStatus.INACTIVE);
    assertThatThrownBy(() -> service.importProducts(user,
        new CatalogImportRequest(List.of(new CatalogImportRequest.Row(8, product)))))
        .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Row 8: Supplier must be active");
  }
}
