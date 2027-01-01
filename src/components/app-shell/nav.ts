import {
  LayoutDashboard,
  FileText,
  Bike,
  MapPin,
  MessageCircle,
  CalendarCheck,
  CalendarClock,
  Wallet,
  TrendingUp,
  LineChart,
  Wrench,
  Users,
  UserCog,
  FolderArchive,
  Settings,
  Handshake,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import type { Screen } from "@/lib/permissoes";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  key: Screen;
}

export const navItems: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, key: "dashboard" },
  { href: "/locacoes", label: "Locações", icon: FileText, key: "locacoes" },
  { href: "/frota", label: "Frota", icon: Bike, key: "frota" },
  { href: "/rastreamento", label: "Rastreamento", icon: MapPin, key: "rastreamento" },
  { href: "/checklist", label: "Checklist", icon: CalendarCheck, key: "checklist" },
  { href: "/cobrar", label: "Cobrar", icon: MessageCircle, key: "checklist" },
  { href: "/vencimentos", label: "Licenciamento e IPVA", icon: CalendarClock, key: "vencimentos" },
  { href: "/financas", label: "Finanças", icon: Wallet, key: "financas" },
  { href: "/rentabilidade", label: "Rentabilidade", icon: TrendingUp, key: "financas" },
  { href: "/projecao", label: "Previsão de caixa", icon: LineChart, key: "financas" },
  { href: "/manutencoes", label: "Manutenções", icon: Wrench, key: "manutencoes" },
  { href: "/clientes", label: "Clientes", icon: Users, key: "clientes" },
  { href: "/portal-locatarios", label: "Portal dos locatários", icon: Smartphone, key: "clientes" },
  { href: "/documentos", label: "Documentos", icon: FolderArchive, key: "documentos" },
  { href: "/investidores", label: "Investidores", icon: Handshake, key: "investidores" },
  { href: "/usuarios", label: "Usuários", icon: UserCog, key: "usuarios" },
  { href: "/configuracoes", label: "Configurações", icon: Settings, key: "configuracoes" },
];
