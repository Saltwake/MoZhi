import {
  BookIcon,
  BrainIcon,
  CodeXmlIcon,
  CompassIcon,
  FlaskConicalIcon,
  LeafIcon,
  MusicIcon,
  PenLineIcon,
} from "lucide-react";
import type { ComponentType } from "react";

const MAP: Record<string, ComponentType<{ className?: string }>> = {
  book: BookIcon,
  brain: BrainIcon,
  pen: PenLineIcon,
  flask: FlaskConicalIcon,
  leaf: LeafIcon,
  code: CodeXmlIcon,
  compass: CompassIcon,
  music: MusicIcon,
};

export function BaseIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const Icon = MAP[name] ?? BookIcon;
  return <Icon className={className} />;
}