import assert from "node:assert/strict";
import test from "node:test";
import { previewCatalog } from "../../components/partner-preview/catalog";
import { storeTheme } from "../../components/partner-preview/theme";

const item = {
  id: "a", category: "Weight Loss", title: "Tirzepatide", price: 13900, image: "/test.webp", description: "",
};

test("preview derives categories and featured product from the scoped price list", () => {
  const other = { ...item, id: "b", category: "Hair & Skin", title: "Other", price: 8700 };
  const { categories, featured, catalog } = previewCatalog([other, item], "category=Hair+%26+Skin");
  assert.deepEqual(categories.map(c => c.name), ["Weight Loss", "Hair & Skin"]);
  assert.equal(featured?.id, item.id);
  assert.deepEqual(catalog.products.map(p => p.priceCents), [other.price]);
  assert.equal(previewCatalog([other], "").featured, null);
  assert.equal(previewCatalog([], "").catalog.total, 0);
});

test("preview search, page size and bounds follow RX", () => {
  const items = Array.from({ length: 15 }, (_, i) => ({ ...item, id: String(i) }));
  assert.equal(previewCatalog(items, "q=TIRZ").catalog.products.length, 12);
  assert.equal(previewCatalog(items, "page=99").catalog.products.length, 3);
  assert.equal(previewCatalog(items, "q=absent").catalog.total, 0);
});

test("overview inherits RX and low-contrast custom colors never override the theme", () => {
  assert.equal(storeTheme(null, null), undefined);
  assert.equal(storeTheme("#ffffff", "#eeeeee"), undefined);
  assert.equal(Reflect.get(storeTheme("#591653", "#fffaff")!, "--rx-action"), "#591653");
});
