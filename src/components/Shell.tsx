"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { logoutAction } from "@/app/actions";
import { Icon, Logo } from "./ui";

const ALL = [
  { href: "/", label: "داشبورد", icon: "dashboard", roles: ["iran", "kharej"] },
  { href: "/tunnel", label: "تنظیمات تانل", icon: "tunnel", roles: ["iran"] },
  { href: "/nodes", label: "لوکیشن‌ها", icon: "nodes", roles: ["iran"] },
  { href: "/tunnel", label: "اتصال بریج", icon: "link", roles: ["kharej"] },
  { href: "/clean-ips", label: "اسکنر آی‌پی", icon: "shield", roles: ["kharej"] },
  { href: "/exits", label: "سایفون و Tor", icon: "globe", roles: ["kharej"] },
  { href: "/outbounds", label: "Outbounds", icon: "link", roles: ["kharej"] },
  { href: "/routing", label: "Routing", icon: "forward", roles: ["kharej"] },
  { href: "/forwards", label: "فوروارد پورت", icon: "forward", roles: ["iran"] },
  { href: "/service", label: "سرویس و لاگ", icon: "service", roles: ["iran", "kharej"] },
  { href: "/account", label: "حساب کاربری", icon: "user", roles: ["iran", "kharej"] },
];

export default function Shell({
  role,
  username,
  serverName,
  children,
}: {
  role: "iran" | "kharej";
  username: string;
  serverName: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const items = ALL.filter((i) => i.roles.includes(role));
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));

  async function logout() {
    await logoutAction();
    router.replace("/login");
    router.refresh();
  }

  const nav = (
    <>
      <div className="flex items-center gap-3 px-2 pb-6">
        <Logo size={42} />
        <div className="leading-tight">
          <div className="font-bold tracking-tight">
            <span className="gradient-text">WinNet</span> Tunnel
          </div>
          <div className="mt-0.5 text-[0.72rem] text-slate-500">{serverName || "پنل مدیریت"}</div>
        </div>
      </div>

      <div className="mb-5 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs">
        <span className={`dot ${role === "iran" ? "text-cyan-300" : "text-violet-300"}`} />
        <span className="text-slate-300">{role === "iran" ? "سرور ایران · مستر (پورتال)" : "سرور خارج · بریج"}</span>
      </div>

      <nav className="flex flex-col gap-1">
        {items.map((i) => (
          <Link
            key={i.href + i.label}
            href={i.href}
            className="nav-link"
            data-active={active(i.href)}
            onClick={() => setOpen(false)}
          >
            <Icon name={i.icon} size={19} />
            {i.label}
          </Link>
        ))}
      </nav>

      <div className="mt-auto pt-6">
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-cyan-400/30 to-indigo-500/30 text-sm font-bold uppercase">
            {username[0]}
          </div>
          <div className="min-w-0 flex-1 text-sm">
            <div className="truncate font-medium" dir="ltr">
              {username}
            </div>
            <div className="text-[0.7rem] text-slate-500">مدیر</div>
          </div>
          <button
            onClick={logout}
            className="btn btn-ghost btn-sm btn-icon text-slate-400 hover:text-rose-300"
            aria-label="خروج"
            title="خروج"
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen lg:pr-[17rem]">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 right-0 z-30 hidden w-[17rem] flex-col border-l border-white/[0.07] bg-[#070b16]/80 p-5 backdrop-blur-xl lg:flex">
        {nav}
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.07] bg-[#060912]/85 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="flex items-center gap-2.5">
          <Logo size={34} />
          <span className="font-bold">
            <span className="gradient-text">WinNet</span> Tunnel
          </span>
        </div>
        <button className="btn btn-sm btn-icon" onClick={() => setOpen(true)} aria-label="منو">
          <Icon name="menu" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-[17rem] flex-col border-l border-white/10 bg-[#080d1a] p-5">{nav}</aside>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-8 sm:py-10">{children}</main>
    </div>
  );
}
