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

type TrafficType = "internet" | "private";
type Phase = "idle" | "to-ce" | "to-next" | "to-dest" | "done";

const TRAFFIC_OPTIONS = [
	{ id: "internet", label: "SaaS / Internet" },
	{ id: "private", label: "Private (RFC1918)" },
] as const;

const VIEW_W = 390;
const VIEW_H = 368;
const BEAT_MS = 780;

const CLOUDFLARE = makeRect(24, 14, 156, 36);
const DATACENTER = makeRect(210, 14, 156, 36);
const INTERNET = makeRect(24, 82, 156, 34);
const MPLS = makeRect(210, 82, 156, 34);
const SITE_ZONE = makeRect(16, 142, 358, 212);
const APPLIANCE = makeRect(28, 174, 152, 38);
const MPLS_CE = makeRect(204, 174, 158, 38);
const LAN = makeRect(85, 294, 220, 36);

export default function ApplianceLibo(_props: DiagramFallbackProps) {
	return (
		<Diagram label="Hybrid MPLS and local Internet breakout (LIBO). Local devices use the MPLS CE router as their default gateway: private RFC1918 traffic routes over MPLS via BGP, while Internet and SaaS traffic forwards via a static default route to the Cloudflare One Appliance and Cloudflare.">
			<LiboBody />
		</Diagram>
	);
}

function LiboBody() {
	const ctx = useDiagramOrDefault("ApplianceLibo");
	const [traffic, setTraffic] = useState<TrafficType>("internet");
	const [phase, setPhase] = useState<Phase>("idle");
	const [runId, setRunId] = useState(0);

	const running =
		phase === "to-ce" || phase === "to-next" || phase === "to-dest";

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
			phase === "to-ce" ? "to-next" : phase === "to-next" ? "to-dest" : "done";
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

	const isInternet = traffic === "internet";

	const status = isInternet
		? "Static default route → Appliance → Cloudflare (LIBO)"
		: "BGP RFC1918 route → MPLS CE → Private MPLS";

	const sendTraffic = () => {
		setRunId((n) => n + 1);
		if (ctx.reducedMotion) {
			setPhase("done");
		} else {
			setPhase("to-ce");
		}
	};

	const lanToCeFrom = edgePoint(LAN, "top", 0.72);
	const lanToCeTo = edgePoint(MPLS_CE, "bottom");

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
						ariaLabel="Traffic destination type"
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

			{/* Internet / Cloudflare path */}
			<Connector
				from={edgePoint(APPLIANCE, "top")}
				to={edgePoint(INTERNET, "bottom")}
				straight
				active={isInternet}
				ghost={!isInternet}
			/>
			<Connector
				from={edgePoint(INTERNET, "top")}
				to={edgePoint(CLOUDFLARE, "bottom")}
				straight
				active={isInternet}
				ghost={!isInternet}
			/>

			{/* MPLS / Self-hosted path */}
			<Connector
				from={edgePoint(MPLS_CE, "top")}
				to={edgePoint(MPLS, "bottom")}
				straight
				active={!isInternet}
				ghost={isInternet}
			/>
			<Connector
				from={edgePoint(MPLS, "top")}
				to={edgePoint(DATACENTER, "bottom")}
				straight
				active={!isInternet}
				ghost={isInternet}
			/>

			{/* MPLS CE -> Appliance (static default route) */}
			<Connector
				from={edgePoint(MPLS_CE, "left")}
				to={edgePoint(APPLIANCE, "right")}
				straight
				arrowhead
				active={isInternet}
				ghost={!isInternet}
			/>

			{/* LAN -> MPLS CE (default gateway) */}
			<Connector
				from={lanToCeFrom}
				to={lanToCeTo}
				fromSide="top"
				toSide="bottom"
				active
			/>

			<Caption x={MPLS_CE.cx} y={248} anchor="middle" size={7.5}>
				Default gateway
			</Caption>
			<Caption x={192} y={226} anchor="middle" size={7.5}>
				{isInternet ? "0.0.0.0/0 →" : "BGP RFC1918 ↑"}
			</Caption>

			<LabelCard
				rect={CLOUDFLARE}
				label="Cloudflare / SaaS"
				active={isInternet}
				ghost={!isInternet}
				fontSize={9}
			/>
			<LabelCard
				rect={DATACENTER}
				label="Self-hosted / DC"
				active={!isInternet}
				ghost={isInternet}
				fontSize={9}
			/>
			<LabelCard
				rect={INTERNET}
				label="Internet (IPsec)"
				active={isInternet}
				ghost={!isInternet}
				fontSize={9}
			/>
			<LabelCard
				rect={MPLS}
				label="MPLS Network"
				active={!isInternet}
				ghost={isInternet}
				fontSize={9}
			/>
			<LabelCard
				rect={APPLIANCE}
				label="CF One Appliance"
				active={isInternet}
				ghost={!isInternet}
				fontSize={9}
			/>
			<LabelCard
				rect={MPLS_CE}
				label="MPLS CE / L3 Router"
				active
				fontSize={9}
			/>
			<LabelCard rect={LAN} label="Local network (LAN)" active fontSize={9} />

			{!ctx.reducedMotion && phase === "to-ce" && (
				<PacketPulse
					key={`${runId}-ce`}
					path={linePath(lanToCeFrom, lanToCeTo)}
					ms={BEAT_MS}
				/>
			)}
			{!ctx.reducedMotion && phase === "to-next" && (
				<PacketPulse
					key={`${runId}-next`}
					path={
						isInternet
							? linePath(
									edgePoint(MPLS_CE, "left"),
									edgePoint(APPLIANCE, "right"),
								)
							: linePath(edgePoint(MPLS_CE, "top"), edgePoint(MPLS, "bottom"))
					}
					ms={BEAT_MS}
				/>
			)}
			{!ctx.reducedMotion && phase === "to-dest" && (
				<PacketPulse
					key={`${runId}-dest`}
					path={
						isInternet
							? linePath(
									edgePoint(APPLIANCE, "top"),
									edgePoint(CLOUDFLARE, "bottom"),
								)
							: linePath(
									edgePoint(MPLS, "top"),
									edgePoint(DATACENTER, "bottom"),
								)
					}
					ms={BEAT_MS}
				/>
			)}
		</WeldCanvas>
	);
}
