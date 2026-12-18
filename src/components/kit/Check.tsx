import { useId, type ComponentProps, type ReactNode } from "react";
import { Check as Tick } from "lucide-react";
import { Icon } from "./Icon";

/** `.check` — one setting, stated as a sentence, under the field it qualifies.
 *
 *  The native input stays in the DOM and keeps the label, the focus ring and
 *  the form value; only its appearance is ours. A `<div role="checkbox">` would
 *  have meant re-implementing all three, and getting one of them wrong. */
export function Check({
  label,
  type = "checkbox",
  ...rest
}: Omit<ComponentProps<"input">, "type"> & { label: string; type?: "checkbox" | "radio" }) {
  return (
    <label className={type === "radio" ? "check check--radio" : "check"}>
      <input type={type} {...rest} />
      <span className="check__box" aria-hidden>
        <Icon glyph={Tick} size={12} />
      </span>
      <span className="check__label">{label}</span>
    </label>
  );
}

/** Help and its links describe the input without becoming part of its label. */
export function CheckField({ help, detail, ...props }: ComponentProps<typeof Check> & {
  help: ReactNode; detail: ReactNode;
}) {
  const id = useId();
  return <div className="field__group field__group--check">
    <Check {...props} aria-describedby={`${id}-help ${id}-detail`} />
    <p className="field__hint" id={`${id}-help`}>{help}</p>
    <p className="field__hint" id={`${id}-detail`}>{detail}</p>
  </div>;
}
