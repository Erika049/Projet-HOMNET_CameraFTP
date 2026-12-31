import { Table } from "@mantine/core";
import { fireEvent, screen } from "@testing-library/react";
import type { SortState } from "@camera-ftp/shared";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../test/render";
import { SortableTh, sortRows } from "./SortableTh";

type Field = "name" | "date";

function renderHeader(sort: SortState<Field>, onSort = vi.fn(), firstOrder?: "asc" | "desc") {
  renderWithProviders(
    <Table>
      <Table.Thead>
        <Table.Tr>
          <SortableTh field="name" sort={sort} onSort={onSort}>
            Nom
          </SortableTh>
          <SortableTh field="date" sort={sort} onSort={onSort} firstOrder={firstOrder}>
            Date
          </SortableTh>
        </Table.Tr>
      </Table.Thead>
    </Table>,
  );
  return onSort;
}

describe("SortableTh (PH-14)", () => {
  it("annonce la colonne triée et son sens", () => {
    renderHeader({ sort: "name", order: "asc" });
    expect(screen.getByRole("columnheader", { name: /Nom/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    expect(screen.getByRole("columnheader", { name: /Date/ })).toHaveAttribute("aria-sort", "none");
  });

  it("inverse le sens au second clic sur la colonne triée", () => {
    const onSort = renderHeader({ sort: "name", order: "asc" });
    fireEvent.click(screen.getByRole("button", { name: /Nom/ }));
    expect(onSort).toHaveBeenCalledWith({ sort: "name", order: "desc" });
  });

  it("trie une nouvelle colonne dans son sens par défaut", () => {
    const onSort = renderHeader({ sort: "name", order: "asc" }, vi.fn(), "desc");
    fireEvent.click(screen.getByRole("button", { name: /Date/ }));
    expect(onSort).toHaveBeenCalledWith({ sort: "date", order: "desc" });
  });
});

describe("sortRows", () => {
  const rows = [
    { name: "Écluse", size: 10 },
    { name: "caméra 10", size: null },
    { name: "Caméra 2", size: 3 },
  ];
  const value = (row: (typeof rows)[number], field: "name" | "size") => row[field];

  it("compare en français : accents, casse et nombres", () => {
    expect(sortRows(rows, { sort: "name", order: "asc" }, value).map((r) => r.name)).toEqual([
      "Caméra 2",
      "caméra 10",
      "Écluse",
    ]);
  });

  it("laisse les valeurs absentes en fin de liste dans les deux sens", () => {
    expect(sortRows(rows, { sort: "size", order: "asc" }, value).map((r) => r.size)).toEqual([
      3,
      10,
      null,
    ]);
    expect(sortRows(rows, { sort: "size", order: "desc" }, value).map((r) => r.size)).toEqual([
      10,
      3,
      null,
    ]);
  });

  it("ne modifie pas la liste d'origine", () => {
    const copy = [...rows];
    sortRows(rows, { sort: "name", order: "desc" }, value);
    expect(rows).toEqual(copy);
  });
});
