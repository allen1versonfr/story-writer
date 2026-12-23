import Link from "next/link";

type Props = {
  title: string;
  base: string;
  newLabel: string;
  empty: string;
  /** Related lists, one tap away. */
  others?: { href: string; label: string }[];
  items: { id: number; label: string }[];
  current?: number;
  children: React.ReactNode;
};

/** A list beside an editor, so switching between saved items takes one click. */
export function Shelf({ title, base, newLabel, empty, others = [], items, current, children }: Props) {
  return (
    <div className="shelf">
      <aside>
        <div className="heading">
          <h1>{title}</h1>
        </div>
        {others.length > 0 && (
          <div className="others">
            {others.map((other) => (
              <Link key={other.href} href={other.href}>
                {other.label}
              </Link>
            ))}
          </div>
        )}
        <Link href={base} className="button" aria-current={current === undefined ? "page" : undefined}>
          {newLabel}
        </Link>
        {items.length === 0 ? (
          <p className="muted">{empty}</p>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <Link href={`${base}/${item.id}`} aria-current={item.id === current ? "page" : undefined}>
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section>{children}</section>
    </div>
  );
}
