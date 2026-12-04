import type { NodeRect, Point } from "../diagram-weld";
import { Caption, WeldedCard } from "../diagram-weld";

export function linePath(from: Point, to: Point): string {
	return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
}

export function ZoneBox({
	rect,
	label,
	labelY,
	active = false,
}: {
	rect: NodeRect;
	label: string;
	labelY?: number;
	active?: boolean;
}) {
	return (
		<g>
			<WeldedCard rect={rect} dashed muted flat active={active} notches={{}} />
			<Caption x={rect.l + 10} y={labelY ?? rect.t + 14} size={8}>
				{label}
			</Caption>
		</g>
	);
}

export function FailureMark({ x, y }: { x: number; y: number }) {
	return (
		<g className="text-red-500">
			<circle cx={x} cy={y} r={7} fill="currentColor" opacity={0.14} />
			<path
				d={`M ${x - 3} ${y - 3} L ${x + 3} ${y + 3} M ${x + 3} ${y - 3} L ${x - 3} ${y + 3}`}
				stroke="currentColor"
				strokeWidth={1.5}
				strokeLinecap="round"
			/>
		</g>
	);
}
