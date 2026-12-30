package com.company.fashionpos.catalog;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record CatalogImportRequest(
    @NotEmpty @Size(max = 500) List<@NotNull @Valid Row> rows) {
  public record Row(@Min(2) int rowNumber, @NotNull @Valid ProductRequest product) {}
}
