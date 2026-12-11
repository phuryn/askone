import { Children, createElement, isValidElement, useState, useTransition, type ChangeEvent, type FormEvent, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { askForInvoiceCorrection, requestInvoiceNow, saveInvoiceBillingDetails, type CorrectionState } from "@/app/invoice-page-actions";
import { Btn, FieldGroup, FieldLine } from "@/components/kit";
import { BillingForm } from "@/components/screens/InvoiceBillingDetails";
import { InvoiceCorrectionDialog } from "@/components/screens/InvoiceCorrectionDialog";
import { InvoiceOrganization } from "@/components/screens/InvoiceOrganization";
import { InvoiceRequest } from "@/components/screens/InvoiceRequest";
import { invoiceListItems } from "@/lib/invoices/page-model";
import { MOCK_REFERENCE_TIME, sampleCustomer } from "@/lib/invoices/sample";
import { ORGANIZATION_CHANGED_ERROR } from "@/lib/organization-binding";

vi.mock("@/app/invoice-page-actions", () => ({
  askForInvoiceCorrection: vi.fn(),
  requestInvoiceNow: vi.fn(),
  saveInvoiceBillingDetails: vi.fn(),
}));
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState: vi.fn(react.useState), useTransition: vi.fn(react.useTransition) };
});

const seed = sampleCustomer();
const item = invoiceListItems(seed.documents, true, new Date(MOCK_REFERENCE_TIME)).find(row => row.canCorrect)!;
const document = seed.documents[0];
const ask = vi.mocked(askForInvoiceCorrection);
const request = vi.mocked(requestInvoiceNow);
const save = vi.mocked(saveInvoiceBillingDetails);
beforeEach(() => { ask.mockReset(); request.mockReset(); save.mockReset(); });

function buttonAction(children: ReactNode, label: string): (() => void) | undefined {
  for (const node of Children.toArray(children)) {
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) continue;
    if (node.type === Btn && node.props.children === label) return node.props.onClick;
    const action = buttonAction(node.props.children, label);
    if (action) return action;
  }
}

function fieldChange(children: ReactNode, label: string): ((event: ChangeEvent<HTMLInputElement>) => void) | undefined {
  for (const node of Children.toArray(children)) {
    if (!isValidElement<{ label?: string; children?: ReactNode; onChange?: (event: ChangeEvent<HTMLInputElement>) => void }>(node)) continue;
    if (node.type === FieldGroup && node.props.label === label) {
      for (const child of Children.toArray(node.props.children)) {
        if (isValidElement<{ onChange?: (event: ChangeEvent<HTMLInputElement>) => void }>(child) && child.type === FieldLine) {
          return child.props.onChange;
        }
      }
    }
    const found = fieldChange(node.props.children, label);
    if (found) return found;
  }
}

function billingEditor(billing = seed.billing, organization = "org_billing") {
  const onCancel = vi.fn(), onSaved = vi.fn(), onReload = vi.fn();
  const slots: unknown[] = [];
  let tree: ReactElement, transition: Promise<unknown> | undefined;
  function Editor() {
    for (const index of [0, 1, 2]) {
      vi.mocked(useState<unknown>).mockImplementationOnce((initial?: unknown) => {
        if (!(index in slots)) slots[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
        return [slots[index], next => {
          slots[index] = typeof next === "function" ? (next as (previous: unknown) => unknown)(slots[index]) : next;
        }];
      });
    }
    vi.mocked(useTransition).mockImplementationOnce(() => [false, work => { transition = Promise.resolve(work()); }]);
    tree = BillingForm({ billing, onCancel, onSaved, onReload });
    return tree;
  }
  const markup = () => renderToStaticMarkup(createElement(InvoiceOrganization.Provider, { value: organization }, createElement(Editor)));
  return {
    markup,
    onCancel,
    onSaved,
    onReload,
    change(label: string, value: string) {
      markup();
      const handler = fieldChange(tree, label);
      if (!handler) throw new Error(`No field named ${label}`);
      handler({ target: { value } } as ChangeEvent<HTMLInputElement>);
    },
    async submit() {
      markup();
      const onSubmit = (tree.props as { onSubmit?: (event: FormEvent<HTMLFormElement>) => void }).onSubmit;
      if (!onSubmit) throw new Error("BillingForm did not render a form with onSubmit");
      transition = undefined;
      onSubmit({ preventDefault() {} } as FormEvent<HTMLFormElement>);
      await transition;
    },
  };
}

// Render the shipped controls and invoke their handlers in Node. Each control
// owns a state slot and a transition promise for observing what a click does.
function control(render: () => ReactElement, organization: string) {
  let state: CorrectionState = {}, tree: ReactElement, transition: Promise<unknown> | undefined;
  function Control() {
    vi.mocked(useState<CorrectionState>).mockImplementationOnce(() => [state, next => {
      state = (typeof next === "function" ? next(state) : next) ?? {};
    }]);
    vi.mocked(useTransition).mockImplementationOnce(() => [false, work => { transition = Promise.resolve(work()); }]);
    tree = render();
    return tree;
  }
  const markup = () => renderToStaticMarkup(createElement(InvoiceOrganization.Provider, { value: organization }, createElement(Control)));
  return { markup, async click(label: string) {
    markup();
    const action = buttonAction(tree, label);
    if (!action) throw new Error(`No button named ${label}`);
    transition = undefined;
    action();
    await transition;
  } };
}

describe("invoice request controls", () => {
  it("replays a lost correction reply after closing and reopening, then retires the accepted id", async () => {
    const onClose = vi.fn(), onRequested = vi.fn();
    const open = () => control(() => InvoiceCorrectionDialog({ item, billing: seed.billing, onClose, onRequested }), "org_correction");
    ask.mockRejectedValueOnce(new Error("Reply lost")).mockResolvedValue({ document });
    const first = open();
    await first.click("Ask for correction");
    expect(first.markup()).toContain("Retry correction");
    await first.click("Cancel");
    expect(onClose).toHaveBeenCalledOnce();
    const reopened = open();
    await reopened.click("Ask for correction");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1]).toEqual(ask.mock.calls[0]);
    expect(ask.mock.calls[0][0]).toMatchObject({ organization: "org_correction", documentId: item.id, request_id: expect.any(String) });
    expect(onRequested).toHaveBeenCalledOnce();
    expect(reopened.markup()).toContain("listed as pending and gets its number and PDF once issued.");
    expect(reopened.markup()).toContain("Refresh invoices to check its progress.");
    expect(reopened.markup()).not.toContain("appears in the list once");
    await reopened.click("Done");
    await open().click("Ask for correction");
    expect(ask.mock.calls[2]).not.toEqual(ask.mock.calls[0]);
  });

  it.each([undefined, "payment-1"])("replays an unavailable invoice request after reopening, then retires a refusal for %s", async paymentRef => {
    const onReload = vi.fn();
    const open = () => control(() => InvoiceRequest({ paymentRef, onReload }), "org_invoice");
    const trigger = paymentRef === undefined ? "Missing an invoice?" : "Issue now";
    request.mockResolvedValueOnce({ code: "unavailable", error: "Unavailable" }).mockResolvedValueOnce({ code: "request_open", error: "Already open" }).mockResolvedValue({ document });
    const first = open();
    await first.click(trigger);
    expect(first.markup()).toContain("Retry request");
    const reopened = open();
    await reopened.click(trigger);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]).toEqual(request.mock.calls[0]);
    expect(request.mock.calls[0][0]).toEqual({ organization: "org_invoice", request_id: expect.any(String), ...(paymentRef === undefined ? {} : { payment_ref: paymentRef }) });
    const another = open();
    await another.click(trigger);
    expect(request.mock.calls[2]).not.toEqual(request.mock.calls[0]);
    expect(onReload).toHaveBeenCalledOnce();
    expect(another.markup()).toContain("Request sent. The invoice is listed as pending and gets its number and PDF once issued.");
    expect(another.markup()).not.toContain("appears here once");
  });

  it("clears the open-request refusal on Reload, including when the control stays mounted", async () => {
    request.mockResolvedValueOnce({ code: "request_open", error: "An invoice request is already open. Reload the list." });
    const onReload = vi.fn(), missing = control(() => InvoiceRequest({ onReload }), "org_reload");
    await missing.click("Missing an invoice?");
    expect(missing.markup()).toContain("An invoice request is already open.");
    await missing.click("Reload");
    expect(onReload).toHaveBeenCalledOnce();
    expect(missing.markup()).not.toContain("An invoice request is already open.");
    expect(missing.markup()).toContain(">Missing an invoice?</button>");
  });

  it("keeps the billing draft and lets Save details retry after organization_changed, while version_conflict still requires reload", async () => {
    const updated = { ...seed.billing, details: { ...seed.billing.details!, name: "Edited Studio" }, version: "v2" };
    save
      .mockResolvedValueOnce({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR })
      .mockResolvedValueOnce({ saved: true, billing: updated });
    const editor = billingEditor(seed.billing, "org_billing");
    editor.change("Company name", "Edited Studio");
    await editor.submit();

    const refused = editor.markup();
    expect(refused).toContain(ORGANIZATION_CHANGED_ERROR);
    expect(refused).toContain('value="Edited Studio"');
    expect(refused).not.toContain("Reload billing details");
    const saveButton = refused.match(/<button\b[^>]*>Save details<\/button>/)?.[0];
    expect(saveButton).toBeDefined();
    expect(saveButton).not.toContain('disabled=""');

    await editor.submit();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    expect(save.mock.calls[0][0]).toEqual({
      details: { ...seed.billing.details!, name: "Edited Studio" },
      version: seed.billing.version,
      organization: "org_billing",
    });
    expect(editor.onSaved).toHaveBeenCalledExactlyOnceWith(updated);

    save.mockResolvedValueOnce({ code: "version_conflict", error: "These details changed meanwhile. Reload the billing details before saving." });
    const conflicted = billingEditor(seed.billing, "org_billing");
    await conflicted.submit();
    const staleMarkup = conflicted.markup();
    expect(staleMarkup).toContain("These details changed meanwhile.");
    expect(staleMarkup).toContain("Reload billing details");
    expect(staleMarkup.match(/<button\b[^>]*>Save details<\/button>/)?.[0]).toContain('disabled=""');

    save.mockResolvedValueOnce({ code: "invalid_fields", error: "Check the highlighted fields.", fields: { name: "Enter this field." } });
    const invalid = billingEditor(seed.billing, "org_billing");
    await invalid.submit();
    const invalidMarkup = invalid.markup();
    expect(invalidMarkup).toContain("Check the highlighted fields.");
    expect(invalidMarkup).toContain("Enter this field.");
    expect(invalidMarkup).not.toContain("Reload billing details");
  });

  it("keeps Retry correction after organization_changed and leaves only Close on other refusals", async () => {
    const onClose = vi.fn(), onRequested = vi.fn();
    const dialog = control(() => InvoiceCorrectionDialog({ item, billing: seed.billing, onClose, onRequested }), "org_correction_retry");
    ask
      .mockResolvedValueOnce({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR })
      .mockResolvedValueOnce({ document });
    await dialog.click("Ask for correction");
    const refused = dialog.markup();
    expect(refused).toContain(ORGANIZATION_CHANGED_ERROR);
    expect(refused).toContain(">Retry correction</button>");
    expect(refused).toContain(">Cancel</button>");
    expect(refused).not.toContain(">Close</button>");

    await dialog.click("Retry correction");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1][0]).toMatchObject({ organization: "org_correction_retry", documentId: item.id, request_id: expect.any(String) });
    expect(onRequested).toHaveBeenCalledOnce();

    for (const code of ["not_correctable", "correction_pending", "permission", "not_found", "nothing_to_correct", "correction_limit"]) {
      ask.mockResolvedValueOnce({ code, error: `Refused: ${code}` });
      const blocked = control(() => InvoiceCorrectionDialog({ item, billing: seed.billing, onClose, onRequested }), `org_${code}`);
      await blocked.click("Ask for correction");
      const markup = blocked.markup();
      expect(markup).toContain(`Refused: ${code}`);
      expect(markup).not.toContain("Retry correction");
      expect(markup).toContain(">Close</button>");
    }
  });

  it.each([undefined, "payment-org-retry"])("keeps Retry request after organization_changed for %s while already_invoiced and request_open offer Reload", async paymentRef => {
    const onReload = vi.fn();
    const trigger = paymentRef === undefined ? "Missing an invoice?" : "Issue now";
    request
      .mockResolvedValueOnce({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR })
      .mockResolvedValueOnce({ document });
    const req = control(() => InvoiceRequest({ paymentRef, onReload }), "org_invoice_retry");
    await req.click(trigger);
    const refused = req.markup();
    expect(refused).toContain(ORGANIZATION_CHANGED_ERROR);
    expect(refused).toContain(">Retry request</button>");
    expect(refused).not.toContain(">Reload</button>");

    await req.click("Retry request");
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][0]).toMatchObject({
      organization: "org_invoice_retry",
      request_id: expect.any(String),
      ...(paymentRef === undefined ? {} : { payment_ref: paymentRef }),
    });
    expect(onReload).toHaveBeenCalledOnce();

    for (const code of ["already_invoiced", "request_open"]) {
      request.mockResolvedValueOnce({ code, error: `Refused: ${code}` });
      const blocked = control(() => InvoiceRequest({ paymentRef, onReload }), `org_${code}`);
      await blocked.click(trigger);
      const markup = blocked.markup();
      expect(markup).not.toContain("Retry request");
      expect(markup).toContain(">Reload</button>");
    }
  });
});
