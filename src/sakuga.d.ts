import type { HTMLAttributes, Ref } from "react";
type Control = HTMLAttributes<HTMLElement> & {
  ref?: Ref<HTMLElement>;
  checked?: boolean;
  label?: string;
  disabled?: boolean;
};
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "sakuga-button": Control;
      "sakuga-checkbox": Control;
      "sakuga-toggle": Control;
    }
  }
}
