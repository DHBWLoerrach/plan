"use client";

import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import {
  createContext,
  useContext,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
  type ReactNode,
  type TransitionStartFunction,
} from "react";

import type { CourseAreaCount } from "@/app/intern/kurse/data";

import styles from "./course-area-selector.module.css";

const allAreasValue = "__all__";
const selectionHint = "Die Kurskacheln erscheinen nach der Bereichsauswahl.";
const switchErrorMessage = "Der Bereich konnte nicht gewechselt werden. Bitte versuchen Sie es erneut.";

const neverChanges = () => () => {};
const runningInBrowser = () => true;
const renderedOnServer = () => false;

type AreaTransition = {
  pending: boolean;
  startTransition: TransitionStartFunction;
};

type HandoffFocus = "select" | "submit" | null;

const AreaTransitionContext = createContext<AreaTransition | null>(null);

export function CourseAreaScope({ children }: { children: ReactNode }) {
  const [pending, startTransition] = useTransition();
  return <AreaTransitionContext value={{ pending, startTransition }}>{children}</AreaTransitionContext>;
}

export function CourseAreaContent({ children }: { children: ReactNode }) {
  const pending = useContext(AreaTransitionContext)?.pending ?? false;
  return <div className="course-area-content" inert={pending || undefined} aria-busy={pending || undefined}>
    {children}
  </div>;
}

type CourseAreaActionResult = { error?: string } | void;

type CourseAreaSelectorProps = {
  areas: CourseAreaCount[];
  selectedArea?: CourseAreaCount;
  allowAll?: boolean;
  action: (formData: FormData) => Promise<CourseAreaActionResult>;
  children?: ReactNode;
};

function courseCountLabel(count: number): string {
  return `${count} ${count === 1 ? "Kurs" : "Kurse"}`;
}

export function CourseAreaSelector({ areas, selectedArea, allowAll = false, action, children }: CourseAreaSelectorProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const handoffRef = useRef<{ focus: HandoffFocus; areaId: string | null }>({ focus: null, areaId: null });
  const pendingFocusRef = useRef<HandoffFocus>(null);
  const inFlightRef = useRef(false);
  const queuedFormDataRef = useRef<FormData | null>(null);
  const scripted = useSyncExternalStore(neverChanges, runningInBrowser, renderedOnServer);
  const scope = useContext(AreaTransitionContext);
  const [localPending, startLocalTransition] = useTransition();
  const pending = scope?.pending ?? localPending;
  const startTransition = scope?.startTransition ?? startLocalTransition;
  const selectedId = selectedArea?.id ?? "";
  const serverValue = selectedArea?.id ?? (allowAll ? allAreasValue : null);
  const [pendingValue, setPendingValue] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const value = draftValue ?? pendingValue ?? serverValue;
  const needsSelection = !allowAll && !selectedArea;
  const items = [
    ...(allowAll ? [{ value: allAreasValue, label: "Alle Bereiche" }] : []),
    ...areas.map((area) => ({ value: area.id, label: `${area.name} (${courseCountLabel(area.courseCount)})` })),
  ];
  const status = pending
    ? "Bereich wird gewechselt."
    : error
      ? ""
      : selectedArea
        ? `${selectedArea.name}. ${courseCountLabel(selectedArea.courseCount)} in der Ansicht.`
        : allowAll ? "Alle Bereiche werden angezeigt." : "";

  // Serialize rapid switches so a slower earlier request can never overwrite a newer selection on the server.
  function submitArea(nextValue: string) {
    const formData = formRef.current ? new FormData(formRef.current) : new FormData();
    formData.set("areaId", nextValue === allAreasValue ? "" : nextValue);
    formData.set("stay", "1");
    setError(null);
    setPendingValue(nextValue);
    if (inFlightRef.current) {
      queuedFormDataRef.current = formData;
      return;
    }
    inFlightRef.current = true;
    startTransition(async () => {
      let nextError: string | null = null;
      try {
        let currentFormData: FormData | null = formData;
        while (currentFormData) {
          nextError = null;
          try {
            const result = await action(currentFormData);
            if (result?.error) nextError = result.error;
          } catch {
            // Drain any newer queued selection instead of discarding it; surface an error if the final one fails.
            nextError = switchErrorMessage;
          }
          currentFormData = queuedFormDataRef.current;
          queuedFormDataRef.current = null;
        }
      } finally {
        inFlightRef.current = false;
        queuedFormDataRef.current = null;
        startTransition(() => {
          setPendingValue(null);
          setError(nextError);
        });
      }
    });
  }

  function handleValueChange(nextValue: string | null) {
    if (nextValue === null || nextValue === value) return;
    const hadDraft = draftValue !== null;
    setDraftValue(null);
    setError(null);
    if (hadDraft && !inFlightRef.current && nextValue === serverValue) return;
    submitArea(nextValue);
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    if (!scripted) return;
    event.preventDefault();
    if (draftValue === null) return;
    const confirmed = draftValue;
    setDraftValue(null);
    triggerRef.current?.focus();
    if (inFlightRef.current || confirmed !== serverValue) submitArea(confirmed);
  }

  // Carry over focus and any unconfirmed choice from the native fallback without saving it until confirmed.
  const applyHandoff = useEffectEvent(() => {
    const { focus, areaId } = handoffRef.current;
    handoffRef.current = { focus: null, areaId: null };
    if (areaId !== null) {
      pendingFocusRef.current = focus;
      setDraftValue(areaId === "" ? allAreasValue : areaId);
      return;
    }
    if (focus !== null) triggerRef.current?.focus();
  });

  useLayoutEffect(() => {
    if (scripted) applyHandoff();
  }, [scripted]);

  useLayoutEffect(() => {
    if (draftValue === null) return;
    const focus = pendingFocusRef.current;
    pendingFocusRef.current = null;
    if (focus === "submit") submitRef.current?.focus();
    else if (focus === "select") triggerRef.current?.focus();
  }, [draftValue]);

  const nativeSelectRef = (node: HTMLSelectElement | null) => {
    if (!node) return;
    const capture = () => {
      if (document.activeElement === node) handoffRef.current.focus = "select";
      if (node.value !== selectedId && (node.value !== "" || allowAll)) {
        handoffRef.current.areaId = node.value;
      }
    };
    capture();
    return capture;
  };

  const nativeSubmitRef = (node: HTMLButtonElement | null) => {
    if (!node) return;
    const capture = () => {
      if (document.activeElement === node) handoffRef.current.focus = "submit";
    };
    capture();
    return capture;
  };

  return <>
    <form ref={formRef} className="course-area-selector" action={action as (formData: FormData) => Promise<void>} onSubmit={handleFormSubmit} aria-busy={pending || undefined}>
      {/* Server markup stays a working native form until hydration, so failed JS loads never strand the view. */}
      {scripted ? <>
        <Field className={styles.field}>
          <FieldLabel className={styles.label}>Bereich</FieldLabel>
          {needsSelection ? <FieldDescription className={styles.hint}>{selectionHint}</FieldDescription> : null}
          <Select items={items} value={value} onValueChange={handleValueChange} placeholder="Bereich auswählen" required={!allowAll}>
            <SelectTrigger ref={triggerRef} className={styles.trigger}>
              <SelectValue className={styles.value} />
              <svg className={styles.chevron} viewBox="0 0 12 8" aria-hidden="true" focusable="false">
                <path d="M1.2 1.8 6 6.2l4.8-4.4" />
              </svg>
            </SelectTrigger>
            <SelectContent className={styles.content} sideOffset={4}>
              {items.map((item) => <SelectItem key={item.value} value={item.value} label={item.label} className={styles.item}>
                <span>{item.label}</span>
                <SelectItemIndicator className={styles.check}>
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <path d="M3.2 8.4 6.5 11.7 12.8 4.8" />
                  </svg>
                </SelectItemIndicator>
              </SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        {draftValue !== null ? <button ref={submitRef} type="submit" className="button button--ghost">Anzeigen</button> : null}
      </> : <>
        <div className="course-area-selector__field">
          <label htmlFor="course-area">Bereich</label>
          {needsSelection ? <p className="course-area-selector__hint" id="course-area-hint">{selectionHint}</p> : null}
          <select ref={nativeSelectRef} id="course-area" name="areaId" defaultValue={selectedId} required={!allowAll}
            aria-describedby={needsSelection ? "course-area-hint" : undefined}>
            <option value="" disabled={!allowAll}>{allowAll ? "Alle Bereiche" : "Bereich auswählen"}</option>
            {areas.map((area) => <option key={area.id} value={area.id}>
              {area.name} ({courseCountLabel(area.courseCount)})
            </option>)}
          </select>
        </div>
        <button ref={nativeSubmitRef} type="submit" className="button button--ghost">Anzeigen</button>
      </>}
      {children}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </form>
    <p className="sr-only" role="status">{status}</p>
  </>;
}
