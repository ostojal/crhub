// Naslov odgovora. Gmail stavlja mejl u nit samo ako se naslov poklapa, a
// „Re:" (i stari „Re: Re:") ne smeta poklapanju — zato se ne dodaje dvaput.
export function replySubject(subject: string): string {
  const trimmed = subject.trim();
  return /^re:/i.test(trimmed) ? trimmed : `Re: ${trimmed}`;
}
