import { useRef, useEffect } from "react";
export function Toggle({
  name,
  value,
  change,
  checkbox = false,
  disabled = false,
}: {
  name: string;
  value: boolean;
  change: (v: boolean) => void;
  checkbox?: boolean;
  disabled?: boolean;
}) {
  const element = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = element.current as HTMLElement & { checked: boolean };
    const update = () => change(el.checked);
    el.addEventListener("change", update);
    return () => el.removeEventListener("change", update);
  }, [change]);
  return checkbox ? (
    <sakuga-checkbox ref={element} checked={value}>
      {name}
    </sakuga-checkbox>
  ) : (
    <sakuga-toggle
      disabled={disabled}
      ref={element}
      label={name}
      checked={value}
    />
  );
}
