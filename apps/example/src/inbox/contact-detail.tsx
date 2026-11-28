"use client";

import { Button, InboxActions, InboxFields, type InboxDetailProps } from "@bramdenelzen/ded-cms/inbox";

/** Contact form messages: a Reply button to the sender, then every field. */
export function ContactDetail({ entry, fields }: InboxDetailProps) {
  const email = typeof entry.data.email === "string" ? entry.data.email.trim() : "";
  return (
    <>
      {email && (
        <InboxActions>
          <Button variant="primary" asChild>
            <a href={`mailto:${email}?subject=${encodeURIComponent("Re: your message")}`}>
              Reply
            </a>
          </Button>
        </InboxActions>
      )}
      <InboxFields entry={entry} fields={fields} />
    </>
  );
}
