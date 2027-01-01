"use client";

import { contactHref } from "@/lib/back-link";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof Link>, "href"> & { contactId: number };

// Adresa kontakta koja pamti tekuću stranu, za dugme za povratak
export function useContactHref(): (contactId: number) => string {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (contactId) => contactHref(contactId, pathname, search);
}

function Inner({ contactId, ...props }: Props) {
  const href = useContactHref();
  return <Link href={href(contactId)} {...props} />;
}

// Veza ka kontaktu. Koristi se svuda umesto <Link href="/contacts/…">.
export function ContactLink(props: Props) {
  const { contactId, ...rest } = props;
  return (
    <Suspense fallback={<Link href={`/contacts/${contactId}`} {...rest} />}>
      <Inner {...props} />
    </Suspense>
  );
}
