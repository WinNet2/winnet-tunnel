"use client";
import { i18nT } from "@/lib/i18n";
import { useEffect, useState, type ReactNode } from "react";
/** صفحه‌بندی ساده: «قبلی» چپ، شماره‌ی صفحه وسط، «بعدی» راست. */
export default function Pager({ page, pages, onChange }: {
    page: number;
    pages: number;
    onChange: (p: number) => void;
}) {
    if (pages <= 1)
        return null;
    return (<div dir="ltr" className="mt-4 flex items-center justify-between gap-3">
      <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>{i18nT("\u2039 \u0642\u0628\u0644\u06CC")}</button>
      <span className="text-xs tabular-nums text-slate-400">{i18nT("\u0635\u0641\u062D\u0647") + " "}{page}{" " + i18nT("\u0627\u0632") + " "}{pages}</span>
      <button type="button" className="btn btn-sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>{i18nT("\u0628\u0639\u062F\u06CC \u203A")}</button>
    </div>);
}
/** بدنه‌ی صفحه‌ی اسلایدی: با تغییر `k` محتوا با انیمیشن ظاهر می‌شود، بدون رفرش صفحه. */
export function SlidePage({ k, dir = 1, children }: {
    k: string | number;
    dir?: 1 | -1;
    children: ReactNode;
}) {
    const [anim, setAnim] = useState(true);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setAnim(true);
        const t = setTimeout(() => setAnim(false), 350);
        return () => clearTimeout(t);
    }, [k]);
    return (<div key={String(k)} className="min-w-0" style={anim ? { animation: `${dir > 0 ? "wnSlideNext" : "wnSlidePrev"} .3s ease` } : undefined}>
      {children}
    </div>);
}
