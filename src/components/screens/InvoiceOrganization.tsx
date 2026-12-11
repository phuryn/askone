"use client";
import { createContext, useContext } from "react";
// The organization from the Invoices page's latest load. Every write sends it
// back and the server refuses the write unless it is still the session's active
// organization, so switching organization in another tab can never retarget a
// draft or a request rendered for the first one. It only ever causes a
// refusal: the server still takes the customer from the verified session.
export const InvoiceOrganization = createContext<string | undefined>(undefined);
export const useInvoiceOrganization = () => useContext(InvoiceOrganization);
