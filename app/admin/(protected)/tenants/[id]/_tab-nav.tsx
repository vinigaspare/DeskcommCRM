"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/hooks/i18n/useT";
import { opcaoSegmentada, trilhoSegmentado } from "@/components/ui/segmentado-classes";

interface TabItem {
  label: string;
  href: string;
  disabled: boolean;
}

interface TabNavProps {
  basePath: string;
  tabs: TabItem[];
}

export function TabNav({ basePath, tabs }: TabNavProps) {
  const t = useT();
  const pathname = usePathname();

  return (
    <div className={trilhoSegmentado}>
      {tabs.map((tab) => {
        const href = basePath + tab.href;
        // Overview matches exactly; others match as prefix
        const isActive = tab.href === ""
          ? pathname === basePath || pathname === basePath + "/"
          : pathname.startsWith(href);

        return (
          <Link
            key={tab.label}
            href={tab.disabled ? "#" : href}
            aria-disabled={tab.disabled}
            aria-current={!tab.disabled && isActive ? "page" : undefined}
            className={opcaoSegmentada(!tab.disabled && isActive)}
          >
            {t(tab.label)}
            {tab.disabled && (
              <span className="text-xs font-normal">
                {t("em breve")}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
