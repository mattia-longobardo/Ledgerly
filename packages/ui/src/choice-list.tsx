// A list of choices of a dialog: each one a title and a line of what it does. A choice is a button,
// or a link when it opens a page of its own (`href`).
import { Link } from "./router";

const CHOICE =
  "focus-ring flex w-full flex-col items-start gap-0.5 rounded-ctl border border-border p-3 text-left hover:bg-hover";

interface Choice {
  key: string;
  title: string;
  description: string;
  onSelect: () => void;
  /** A page of its own: a link, and `onSelect` runs as it is followed. */
  href?: string;
}

export function ChoiceList({ choices }: { choices: Choice[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {choices.map(({ key, title, description, onSelect, href }) => {
        const body = (
          <>
            <span className="font-medium">{title}</span>
            <span className="text-sm text-muted">{description}</span>
          </>
        );
        return (
          <li key={key}>
            {href ? (
              <Link href={href} className={CHOICE} onClick={onSelect}>
                {body}
              </Link>
            ) : (
              <button type="button" className={CHOICE} onClick={onSelect}>
                {body}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
