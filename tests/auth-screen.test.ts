import { beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const state = vi.hoisted(() => ({
  status: "signed-out",
  message: "",
  session: null as null | { user: { id: string } },
  refreshAccess: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("../src/lib/use-workspace-auth", () => ({ useWorkspaceAuth: () => state }));
vi.mock("../src/lib/supabase", () => ({
  supabase: {}, loadData: vi.fn(), rpc: vi.fn(),
}));
import BharaApp from "../src/components/bhara-app";

beforeEach(() => {
  state.session = null;
  state.message = "";
  state.status = "signed-out";
});

it.each(["error"])(
  "keeps sign-in and sign-up available when a saved session is %s",
  (status) => {
    state.status = status;
    state.session = { user: { id: "saved-account" } };
    state.message = "Your session could not be verified.";
    const html = renderToStaticMarkup(createElement(BharaApp));
    expect(html).toContain('aria-label="Sign in"');
    expect(html).toContain('>Sign up</button>');
    expect(html).toContain("Check session again");
    expect(html).toContain(state.message);
    expect(html).not.toContain('class="app-shell"');
  },
);

it("shows both authentication options for a signed-out visitor", () => {
  const html = renderToStaticMarkup(createElement(BharaApp));
  expect(html).toContain('aria-label="Sign in"');
  expect(html).toContain('>Sign up</button>');
  expect(html).not.toContain("Check session again");
});
