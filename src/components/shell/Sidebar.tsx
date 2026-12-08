import { Link, NavLink, useLocation } from 'react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { visibleNavigation, sectionOf, type NavItem } from '@/app/navigation';
import { useOrg } from '@/features/org/OrgProvider';
import { env } from '@/lib/env';
import { cn } from '@/lib/utils';
import { BrandMark } from './BrandMark';

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { can, moduleEnabled, org } = useOrg();
  const items = visibleNavigation(can, moduleEnabled);

  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-30 hidden flex-col bg-ink text-zinc-400 transition-[width] duration-200 lg:flex',
        collapsed ? 'w-[72px]' : 'w-64',
      )}
    >
      <div className={cn('flex h-14 shrink-0 items-center gap-2.5 border-b border-white/[0.07]', collapsed ? 'justify-center' : 'px-5')}>
        <BrandMark inverted className="size-7 shrink-0" />
        {!collapsed && <span className="truncate text-[15px] font-semibold tracking-tight text-white">{env.appName}</span>}
      </div>

      <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4">
        <ul className="space-y-0.5">
          {items.map((item) => (
            <SidebarItem key={item.key} item={item} collapsed={collapsed} />
          ))}
        </ul>
      </nav>

      <div className="shrink-0 border-t border-white/[0.07] p-3">
        {!collapsed && org && (
          <div className="mb-2 px-2">
            <p className="truncate text-[13px] font-medium text-zinc-200" title={org.name}>
              {org.name}
            </p>
            <p className="truncate text-xs text-zinc-500">{org.role_name}</p>
          </div>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
          title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 text-[13px] text-zinc-400 hover:bg-white/[0.06] hover:text-white',
            collapsed && 'justify-center',
          )}
        >
          {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
          {!collapsed && 'Contraer menú'}
        </button>
      </div>
    </aside>
  );
}

function SidebarItem({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const { pathname } = useLocation();
  const section = sectionOf(item);
  const active = pathname === section || pathname.startsWith(`${section}/`);
  const Icon = item.icon;
  const showChildren = active && !collapsed && (item.children?.length ?? 0) > 1;

  return (
    <li>
      <Link
        to={item.to}
        title={collapsed ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'relative flex h-10 items-center gap-3 rounded-[var(--radius-control)] text-[13.5px] font-medium transition-colors',
          collapsed ? 'justify-center' : 'px-3',
          active ? 'bg-white/[0.07] text-white' : 'hover:bg-white/[0.04] hover:text-zinc-100',
        )}
      >
        {active && <span aria-hidden className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-wine-200" />}
        <Icon className={cn('size-[18px] shrink-0', active ? 'text-white' : 'text-zinc-500')} aria-hidden />
        <span className={cn('truncate', collapsed && 'sr-only')}>{item.label}</span>
      </Link>
      {showChildren && (
        <ul className="mt-0.5 mb-1.5 ml-[22px] space-y-0.5 border-l border-white/[0.08] pl-3">
          {item.children?.map((child) => (
            <li key={child.to}>
              <NavLink
                to={child.to}
                end={child.end}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-8 items-center rounded-md px-2.5 py-1 text-[13px] transition-colors',
                    isActive ? 'font-medium text-white' : 'text-zinc-500 hover:text-zinc-200',
                  )
                }
              >
                {child.label}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
