package com.company.fashionpos.inventory;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.company.fashionpos.branch.*;
import com.company.fashionpos.catalog.*;
import com.company.fashionpos.organization.Organization;
import com.company.fashionpos.shared.security.AuthenticatedUser;
import java.math.BigDecimal;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;

class ReorderLevelsTest {
  @Test
  void createsZeroStockRecordForAuthorizedActiveProductAndLocation() {
    var inventory = mock(InventoryRepository.class);
    var branches = mock(BranchRepository.class);
    var branchAccess = mock(BranchService.class);
    var products = mock(ProductRepository.class);
    var service = new InventoryService(inventory, mock(StockAdjustmentRepository.class), mock(StockIntakeRepository.class), branches, branchAccess, products, mock(com.company.fashionpos.shared.audit.AuditEventService.class));
    UUID orgId = UUID.randomUUID(), branchId = UUID.randomUUID(), productId = UUID.randomUUID();
    var user = new AuthenticatedUser(UUID.randomUUID(), "admin@example.test", "Admin", orgId, Set.of(branchId), Set.of("ADMIN"), Set.of("Admin"), Set.of("admin:manage"));
    var org = mock(Organization.class); when(org.getId()).thenReturn(orgId);
    var branch = mock(Branch.class); when(branch.getId()).thenReturn(branchId); when(branch.getName()).thenReturn("Shop"); when(branch.getStatus()).thenReturn(BranchStatus.ACTIVE);
    var category = mock(ProductCategory.class); when(category.getName()).thenReturn("Spirits");
    var product = mock(ProductItem.class); when(product.getId()).thenReturn(productId); when(product.getDisplayName()).thenReturn("Gin"); when(product.getSku()).thenReturn("GIN"); when(product.getCategory()).thenReturn(category); when(product.getUnitPrice()).thenReturn(BigDecimal.TEN); when(product.getOrganization()).thenReturn(org); when(product.isSellable()).thenReturn(true);
    when(branches.findWithinOrganization(branchId, orgId)).thenReturn(Optional.of(branch));
    when(products.findForMutation(productId, orgId)).thenReturn(Optional.of(product));
    when(inventory.findForMutation(orgId, branchId, productId)).thenReturn(Optional.empty());
    when(inventory.save(any(InventoryItem.class))).thenAnswer(call -> call.getArgument(0));
    var result = service.setProductReorderLevel(user, branchId, productId, new InventoryReorderLevelRequest(8));
    assertThat(result.reorderLevel()).isEqualTo(8);
    assertThat(result.quantityOnHand()).isZero();
    assertThat(result.productId()).isEqualTo(productId);
    verify(branchAccess).requireBranchAccess(user, branchId);
    verify(inventory).save(any(InventoryItem.class));
  }

  @Test
  void rejectsAnUnauthorizedLocationBeforeChangingInventory() {
    var inventory = mock(InventoryRepository.class);
    var branchAccess = mock(BranchService.class);
    var service = new InventoryService(inventory, mock(StockAdjustmentRepository.class), mock(StockIntakeRepository.class), mock(BranchRepository.class), branchAccess, mock(ProductRepository.class), mock(com.company.fashionpos.shared.audit.AuditEventService.class));
    UUID org = UUID.randomUUID(), branch = UUID.randomUUID(), product = UUID.randomUUID();
    var user = new AuthenticatedUser(UUID.randomUUID(), "staff@example.test", "Staff", org, Set.of(), Set.of(), Set.of(), Set.of("inventory:adjust"));
    doThrow(new AccessDeniedException("Outside scope")).when(branchAccess).requireBranchAccess(user, branch);
    assertThatThrownBy(() -> service.setProductReorderLevel(user, branch, product, new InventoryReorderLevelRequest(5))).isInstanceOf(AccessDeniedException.class);
    verifyNoInteractions(inventory);
  }
}
