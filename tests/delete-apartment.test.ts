import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DeleteApartmentForm } from "../src/components/delete-apartment-form";
import { emptyData } from "../src/lib/types";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/supabase", () => ({ rpc }));
const onDeleted = vi.fn();
const props = { apartment: { id: "a1", name: "Example Apartment" }, data: emptyData, onDeleted, onCancel: vi.fn() };
beforeEach(() => { vi.clearAllMocks(); rpc.mockResolvedValue(null); });
it("requires the exact apartment name before sending any deletion", async () => {
  const form = new FormData();
  form.set("confirm_name", "Another Apartment");
  await expect(DeleteApartmentForm(props).props.onSubmit(form)).rejects.toThrow("exactly");
  expect(rpc).not.toHaveBeenCalled();
  expect(onDeleted).not.toHaveBeenCalled();
});
it("submits the selected apartment and refreshes only after success", async () => {
  const form = new FormData();
  form.set("confirm_name", "Example Apartment");
  await DeleteApartmentForm(props).props.onSubmit(form);
  expect(rpc).toHaveBeenCalledWith("delete_apartment", { p_apartment: "a1", p_confirm_name: "Example Apartment" });
  expect(onDeleted).toHaveBeenCalledOnce();
});
it("keeps the dialog open on a database error", async () => {
  rpc.mockRejectedValue(new Error("Deletion failed"));
  const form = new FormData();
  form.set("confirm_name", "Example Apartment");
  await expect(DeleteApartmentForm(props).props.onSubmit(form)).rejects.toThrow("Deletion failed");
  expect(onDeleted).not.toHaveBeenCalled();
});
it("explains permanent deletion and shared tenant preservation, even for an empty apartment", () => {
  const html = renderToStaticMarkup(DeleteApartmentForm(props));
  expect(html).toContain("all 0 flats");
  expect(html).toContain("including inactive flats");
  expect(html).toContain("unless they have a tenancy in another apartment");
  expect(html).toContain("cannot be undone");
  expect(html).toContain("Cancel");
});
