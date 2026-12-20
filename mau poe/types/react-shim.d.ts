// Minimal but typed React declarations for environments without @types/react. Delete when real @types/react is installed.
declare module "react" {
  export type ReactNode = any;
  export type ReactElement = any;
  export type CSSProperties = { [k: string]: any };
  export type Ref<T> = ((el: T | null) => void) | { current: T | null } | null;
  export type RefObject<T> = { current: T | null };
  export type Dispatch<A> = (a: A) => void;
  export type SetStateAction<S> = S | ((prev: S) => S);
  export type ComponentType<P = any> = (props: P) => any;
  export type PropsWithChildren<P = {}> = P & { children?: ReactNode };
  export type KeyboardEvent<T = any> = any;
  export type MouseEvent<T = any> = any;
  export type ChangeEvent<T = any> = any;
  export type FormEvent<T = any> = any;
  export type DragEvent<T = any> = any;
  export type FocusEvent<T = any> = any;
  export function useState<S>(init: S | (() => S)): [S, (v: S | ((prev: S) => S)) => void];
  export function useEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useLayoutEffect(fn: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useMemo<T>(fn: () => T, deps: readonly unknown[]): T;
  export function useCallback<T extends (...a: any[]) => any>(fn: T, deps: readonly unknown[]): T;
  export function useRef<T>(init: T): { current: T };
  export function useRef<T>(init: T | null): { current: T | null };
  export function useId(): string;
  export function useReducer<S, A>(r: (s: S, a: A) => S, init: S): [S, (a: A) => void];
  export function useContext<T>(c: Context<T>): T;
  export function useSyncExternalStore<T>(
    sub: (cb: () => void) => () => void,
    get: () => T,
    getServer?: () => T,
  ): T;
  export function useImperativeHandle<T>(ref: any, init: () => T, deps?: readonly unknown[]): void;
  export function useTransition(): [boolean, (fn: () => void) => void];
  export function useDeferredValue<T>(v: T): T;
  export interface Context<T> {
    Provider: (props: { value: T; children?: any }) => any;
    Consumer: any;
  }
  export function createContext<T>(def: T): Context<T>;
  export function forwardRef<T = any, P = any>(
    render: (props: P, ref: any) => any,
  ): (props: P & { ref?: any }) => any;
  export function cloneElement(el: any, props?: any, ...children: any[]): any;
  export function isValidElement(x: any): boolean;
  export function createElement(type: any, props?: any, ...children: any[]): any;
  export const Children: {
    map<T>(c: any, f: (x: any, i: number) => T): T[];
    toArray(c: any): any[];
    count(c: any): number;
    only(c: any): any;
  };
  export const Fragment: any;
  export const StrictMode: any;
  export function memo<T>(c: T): T;
  const R: any;
  export default R;
}
declare module "react/jsx-runtime" {
  export const jsx: any;
  export const jsxs: any;
  export const Fragment: any;
}
declare module "react-dom/client" {
  export function createRoot(el: Element | DocumentFragment): {
    render(node: any): void;
    unmount(): void;
  };
}
declare module "react-dom" {
  export function createPortal(children: any, container: Element | DocumentFragment): any;
  export function flushSync(fn: () => void): void;
}
declare namespace JSX {
  interface IntrinsicAttributes {
    key?: string | number;
  }
  interface ElementChildrenAttribute {
    children: {};
  }
  interface IntrinsicElements {
    [k: string]: {
      [attr: string]: any;
      onChange?: (e: any) => void;
      onClick?: (e: any) => void;
      onSubmit?: (e: any) => void;
      onKeyDown?: (e: any) => void;
      onInput?: (e: any) => void;
      onFocus?: (e: any) => void;
      onBlur?: (e: any) => void;
    };
  }
  interface Element {}
}
declare module "react-dom/server" {
  export function renderToStaticMarkup(e: any): string;
}
declare module "*.css";
