const SHOWN = 5;

// Kratak spisak u dijalozima za grupne akcije (izbor može da ima i stotine
// kontakata)
export function ContactNames({ contacts }: { contacts: { name: string }[] }) {
  if (contacts.length === 1) {
    return (
      <>
        Kontakt:{" "}
        <span className="font-medium text-foreground">{contacts[0].name}</span>
      </>
    );
  }
  const rest = contacts.length - SHOWN;
  return (
    <>
      Kontakti:{" "}
      {contacts
        .slice(0, SHOWN)
        .map((c) => c.name)
        .join(", ")}
      {rest > 0 && ` i još ${rest}`}
    </>
  );
}
