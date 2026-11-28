"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { MenuItem } from "@bramdenelzen/ded-cms";
import styles from "./styles.module.css";

/**
 * The header's navigation: dropdowns open on hover (mouse) or with their toggle button
 * (click, tap, Enter/Space), close with Escape or a click elsewhere, and nest as deep as the menu goes.
 * On small screens the whole menu folds behind a "Menu" button.
 */
export function NavMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (items.length === 0) return <span className={styles.spacer} />;
  return (
    <nav className={styles.nav} aria-label="Main">
      <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        Menu
      </button>
      <ul id={id} className={styles.menu} data-open={open || undefined}>
        {items.map((item) => (
          <Item key={item.id} item={item} level={1} />
        ))}
      </ul>
    </nav>
  );
}

function Item({ item, level }: { item: MenuItem; level: number }) {
  const [open, setOpen] = useState(false);
  const [flip, setFlip] = useState(false);
  const li = useRef<HTMLLIElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const hasSub = item.children.length > 0;

  // Close when the user clicks or tabs somewhere outside this item.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!li.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
    };
  }, [open]);

  // A dropdown near the right edge of the screen opens to the left instead, so it stays visible.
  const place = () => {
    requestAnimationFrame(() => {
      const sub = li.current?.querySelector(":scope > ul");
      const width = sub?.getBoundingClientRect().width ?? 0;
      if (!sub || !width || getComputedStyle(sub).position !== "absolute") return;
      const room = window.innerWidth - li.current!.getBoundingClientRect()[level === 1 ? "left" : "right"];
      setFlip(room < width + 8);
    });
  };
  useEffect(() => {
    if (open) place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
      toggle.current?.focus();
    }
  };

  const label = item.label || "Untitled";
  const link = item.href ? (
    <a href={item.href} className={styles.link} target={item.newTab ? "_blank" : undefined} rel={item.newTab ? "noreferrer" : undefined}>
      {label}
    </a>
  ) : null;

  return (
    <li
      ref={li}
      className={styles.item}
      data-open={open || undefined}
      data-flip={flip || undefined}
      onKeyDown={onKeyDown}
      onMouseEnter={hasSub ? place : undefined}
    >
      <div className={styles.row}>
        {link ?? (hasSub ? null : <span className={styles.link}>{label}</span>)}
        {hasSub && (
          <button
            ref={toggle}
            type="button"
            className={link ? styles.caret : `${styles.link} ${styles.parent}`}
            aria-expanded={open}
            aria-controls={id}
            aria-label={link ? `${label} submenu` : undefined}
            onClick={() => setOpen(!open)}
          >
            {!link && label}
            <span className={styles.chevron} aria-hidden>
              ▾
            </span>
          </button>
        )}
      </div>
      {hasSub && (
        <ul id={id} className={styles.sub}>
          {item.children.map((child) => (
            <Item key={child.id} item={child} level={level + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}
