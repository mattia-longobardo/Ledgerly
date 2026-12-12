"use client";

// The routing adapter (rewrite plan R3, audit UI-DS-20): `packages/ui` names no router. A container
// gives its own through `<RouterProvider>` (the web app gives Next's, `apps/web/src/platform/router.tsx`);
// without one, a link is a plain `<a>` and a navigation loads the page, which is what a static
// package needs.
import {
  type AnchorHTMLAttributes,
  type ComponentType,
  createContext,
  type ReactNode,
  type Ref,
  useContext,
} from "react";

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  /** An address of the app (`/settings/profile?tab=x`), or an absolute URL. */
  href: string;
  ref?: Ref<HTMLAnchorElement>;
  /** `false`: the router loads nothing before the click (the menu: one request per link on each page). */
  prefetch?: false;
}

/** What a screen asks of the router. */
export interface AppRouter {
  push: (href: string) => void;
  replace: (href: string) => void;
  /** Reads the screen's data again. */
  refresh: () => void;
}

export interface RouterAdapter {
  Link: ComponentType<LinkProps>;
  useRouter: () => AppRouter;
  usePathname: () => string;
}

function PlainLink(props: LinkProps) {
  // A plain anchor loads nothing before the click: `prefetch` is not an attribute of it.
  return <a {...{ ...props, prefetch: undefined }} />;
}

const PLAIN_ROUTER: AppRouter = {
  push: (href) => window.location.assign(href),
  replace: (href) => window.location.replace(href),
  refresh: () => window.location.reload(),
};

const PLAIN: RouterAdapter = {
  Link: PlainLink,
  useRouter: () => PLAIN_ROUTER,
  usePathname: () => (typeof window === "undefined" ? "/" : window.location.pathname),
};

const RouterContext = createContext<RouterAdapter>(PLAIN);

export function RouterProvider({ adapter, children }: { adapter: RouterAdapter; children: ReactNode }) {
  return <RouterContext.Provider value={adapter}>{children}</RouterContext.Provider>;
}

export function Link(props: LinkProps) {
  const { Link: Implementation } = useContext(RouterContext);
  return <Implementation {...props} />;
}

/**
 * A link that only changes the address: the open page keeps its data and its scroll, and the screens
 * that read the address draw again (Next syncs `useSearchParams` with the History API). A chart's mode
 * is one: following the link reloaded the page and brought it back to the top (owner, 2026-12-12).
 * Without JavaScript, or with a modifier key, it is the plain link.
 */
export function ShallowLink(props: LinkProps) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        props.onClick?.(event);
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        window.history.pushState(null, "", props.href);
      }}
    />
  );
}

/** The path of the open page, without its query. */
export function usePathname(): string {
  return useContext(RouterContext).usePathname();
}

/** The router of the container: a screen pushes a page or reads its data again. */
export function useRouter(): AppRouter {
  return useContext(RouterContext).useRouter();
}
