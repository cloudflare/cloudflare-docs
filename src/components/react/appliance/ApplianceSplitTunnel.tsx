"use client";

import { useEffect, useState } from "react";
import { Diagram, useDiagramOrDefault } from "@cloudflare/nimbus-docs/react";
import { Tabs } from "@/components/react/diagram";
import {
	Caption,
	Connector,
	LabelCard,
	edgePoint,
	makeRect,
} from "../diagram-weld";
import { WeldCanvas } from "../container/WeldCanvas";
import { LabeledButton, Toolbar } from "../container/Transport";
import type { DiagramFallbackProps } from "../container/DiagramFallback";
import { PacketPulse } from "../mesh/PacketPulse";
import { ZoneBox, linePath } from "./ApplianceKit";

type TrafficType = "web" | "other";
type Phase = "idle" | "to-fw" | "to-next" | "to-dest" | "done";

const TRAFFIC_OPTIONS = [
	{ id: "web", label: "Web (TCP 80/443)" },
	{ id: "other", label: "Other / VPN" },
] as const;

const VIEW_W = 390;
const VIEW_H = 368;
const BEAT_MS = 780;

const CLOUDFLARE = makeRect(24, 14, 156, 36);
const VPN_OTHER = makeRect(210, 14, 156, 36);
const INTERNET = makeRect(24, 82, 342, 34);
const SITE_ZONE = makeRect(16, 142, 358, 212);
const APPLIANCE = makeRect(28, 174, 152, 38);
const FIREWALL = makeRect(204, 174, 158, 38);
const LAN = makeRect(85, 294, 220, 36);

export default function ApplianceSplitTunnel(_props: DiagramFallbackProps) {
	return (
		<Diagram label="Split tunneling with policy-based routing (PBR). Local devices use the on-premises firewall as their default gateway: web traffic (TCP 80/443) routes to the Cloudflare One Appliance and Cloudflare, while all other traffic exits directly through the firewall.">
			<SplitTunnelBody />
		</Diagram>
	);
}

function SplitTunnelBody() {
	const ctx = useDiagramOrDefault("ApplianceSplitTunnel");
	const [traffic, setTraffic] = useState<TrafficType>("web");
	const [phase, setPhase] = useState<Phase>("idle");
	const [runId, setRunId] = useState(0);

	const running =
		phase === "to-fw" || phase === "to-next" || phase === "to-dest";

	useEffect(() => {
		if (
			!running ||
			!ctx.playing ||
			ctx.reducedMotion ||
			!ctx.visible ||
			!ctx.tabVisible
		)
			return;
		const next: Phase =
			phase === "to-fw" ? "to-next" : phase === "to-next" ? "to-dest" : "done";
		const timer = setTimeout(() => setPhase(next), BEAT_MS);
		return () => clearTimeout(timer);
	}, [
		phase,
		running,
		ctx.playing,
		ctx.reducedMotion,
		ctx.visible,
		ctx.tabVisible,
	]);

	const isWeb = traffic === "web";

	const status = isWeb
		? "PBR match (TCP 80/443) → Appliance → Cloudflare SWG"
		: "Non-web traffic → exits directly via on-prem firewall";

	const sendTraffic = () => {
		setRunId((n) => n + 1);
		if (ctx.reducedMotion) {
			setPhase("done");
		} else {
			setPhase("to-fw");
		}
	};

	const lanToFwFrom = edgePoint(LAN, "top", 0.72);
	const lanToFwTo = edgePoint(FIREWALL, "bottom");

	const inetLeftBottom = { x: APPLIANCE.cx, y: INTERNET.b };
	const inetLeftTop = { x: CLOUDFLARE.cx, y: INTERNET.t };
	const inetRightBottom = { x: FIREWALL.cx, y: INTERNET.b };
	const inetRightTop = { x: VPN_OTHER.cx, y: INTERNET.t };

	return (
		<WeldCanvas
			width={VIEW_W}
			height={VIEW_H}
			liveStatus={status}
			controls={
				<Toolbar status={status}>
					<Tabs
						options={TRAFFIC_OPTIONS}
						active={traffic}
						onChange={(next) => {
							setTraffic(next);
							setPhase("idle");
						}}
						disabled={running}
						ariaLabel="Traffic type for policy-based routing"
					/>
					<LabeledButton
						ariaLabel="Send traffic from LAN"
						onClick={sendTraffic}
						disabled={running}
						highlight
					>
						Send traffic
					</LabeledButton>
				</Toolbar>
			}
		>
			<ZoneBox rect={SITE_ZONE} label="Site network" />

			{/* Web path via Appliance -> Internet -> Cloudflare */}
			<Connector
				from={edgePoint(APPLIANCE, "top")}
				to={inetLeftBottom}
				straight
				active={isWeb}
				ghost={!isWeb}
			/>
			<Connector
				from={inetLeftTop}
				to={edgePoint(CLOUDFLARE, "bottom")}
				straight
				active={isWeb}
				ghost={!isWeb}
			/>

			{/* Non-web path via Firewall -> Internet -> VPN / Other */}
			<Connector
				from={edgePoint(FIREWALL, "top")}
				to={inetRightBottom}
				straight
				active={!isWeb}
				ghost={isWeb}
			/>
			<Connector
				from={inetRightTop}
				to={edgePoint(VPN_OTHER, "bottom")}
				straight
				active={!isWeb}
				ghost={isWeb}
			/>

			{/* Firewall -> Appliance (PBR) */}
			<Connector
				from={edgePoint(FIREWALL, "left")}
				to={edgePoint(APPLIANCE, "right")}
				straight
				arrowhead
				active={isWeb}
				ghost={!isWeb}
			/>

			{/* LAN -> Firewall (default gateway) */}
			<Connector
				from={lanToFwFrom}
				to={lanToFwTo}
				fromSide="top"
				toSide="bottom"
				active
			/>

			<Caption x={FIREWALL.cx} y={248} anchor="middle" size={7.5}>
				Default gateway (PBR)
			</Caption>
			<Caption x={192} y={226} anchor="middle" size={7.5}>
				{isWeb ? "TCP 80/443 →" : "Other ↑"}
			</Caption>

			<LabelCard
				rect={CLOUDFLARE}
				label="Cloudflare (SWG)"
				active={isWeb}
				ghost={!isWeb}
				fontSize={9}
			/>
			<LabelCard
				rect={VPN_OTHER}
				label="Direct / Existing VPN"
				active={!isWeb}
				ghost={isWeb}
				fontSize={9}
			/>
			<LabelCard
				rect={INTERNET}
				label="Internet (ISP · ≥2 public IPs)"
				fontSize={9}
			/>
			<LabelCard
				rect={APPLIANCE}
				label="CF One Appliance"
				active={isWeb}
				ghost={!isWeb}
				fontSize={9}
			/>
			<LabelCard rect={FIREWALL} label="On-prem Firewall" active fontSize={9} />
			<LabelCard rect={LAN} label="Local network (LAN)" active fontSize={9} />

			{!ctx.reducedMotion && phase === "to-fw" && (
				<PacketPulse
					key={`${runId}-fw`}
					path={linePath(lanToFwFrom, lanToFwTo)}
					ms={BEAT_MS}
				/>
			)}
			{!ctx.reducedMotion && phase === "to-next" && (
				<PacketPulse
					key={`${runId}-next`}
					path={
						isWeb
							? linePath(
									edgePoint(FIREWALL, "left"),
									edgePoint(APPLIANCE, "right"),
								)
							: linePath(edgePoint(FIREWALL, "top"), inetRightBottom)
					}
					ms={BEAT_MS}
				/>
			)}
			{!ctx.reducedMotion && phase === "to-dest" && (
				<PacketPulse
					key={`${runId}-dest`}
					path={
						isWeb
							? linePath(
									edgePoint(APPLIANCE, "top"),
									edgePoint(CLOUDFLARE, "bottom"),
								)
							: linePath(inetRightTop, edgePoint(VPN_OTHER, "bottom"))
					}
					ms={BEAT_MS}
				/>
			)}
		</WeldCanvas>
	);
}
