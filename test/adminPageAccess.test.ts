import { describe, expect, it, vi } from "vitest";
const guards = vi.hoisted(() => ({ requireAdminSession: vi.fn(async () => { throw new Error("Login required"); }), read: vi.fn(), finalsActor: vi.fn() }));
vi.mock("@/lib/email/resend", () => ({ getEmailConfig: () => null }));
vi.mock("@/lib/adminAuth", () => ({ requireAdminSession: guards.requireAdminSession }));
vi.mock("@/lib/adminRegistrations", () => ({ getAdminRegistrationStats: guards.read, getAllAdminRegistrations: guards.read, getAdminRegistrationDetail: guards.read }));
vi.mock("@/lib/adminAnalyticsData", () => ({ getAdminAnalyticsDataset: guards.read }));
vi.mock("@/lib/adminActivityData", () => ({ getLatestAdminActivity: guards.read }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: {} }));
vi.mock("@/lib/finalsAccess", () => ({ getFinalsActor: guards.finalsActor }));
vi.mock("@/lib/finalistCheckinData", () => ({ getFinalistCheckins: guards.read }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font" }) }));
import FinalsCheckin from "../src/app/admin-finals/page";
import Registrations from "../src/app/admin/page";
import Analytics from "../src/app/admin/analytics/page";
import Activity from "../src/app/admin/activity/page";
import Detail from "../src/app/admin/registrations/[id]/page";

describe("admin pages authenticate before fetching data", () => {
  it.each([
    ["registrations", () => Registrations({ searchParams: {} })],
    ["analytics", () => Analytics({ searchParams: {} })],
    ["activity", () => Activity({ searchParams: {} })],
    ["detail", () => Detail({ params: { id: "test-id" } })],
  ] as const)("protects %s independently of its layout", async (_, render) => {
    await expect(render()).rejects.toThrow("Login required");
    expect(guards.read).not.toHaveBeenCalled();
  });

  it("gives the check-in page without a session the login form and no roster", async () => {
    guards.finalsActor.mockResolvedValue(null);
    const page = await FinalsCheckin();
    expect(guards.finalsActor).toHaveBeenCalledOnce();
    expect(guards.read).not.toHaveBeenCalled();
    expect(page.props.children.props.initial).toBeNull();
  });

  it("does not read the roster before the session check has finished", async () => {
    guards.finalsActor.mockRejectedValue(new Error("Session check failed"));
    await expect(FinalsCheckin()).rejects.toThrow("Session check failed");
    expect(guards.read).not.toHaveBeenCalled();
  });
});
