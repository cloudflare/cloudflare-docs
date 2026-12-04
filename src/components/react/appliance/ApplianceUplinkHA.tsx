"use client";

import { useEffect, useState } from "react";
import { Diagram, useDiagramOrDefault } from "@cloudflare/nimbus-docs/react";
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
import { FailureMark, ZoneBox, linePath } from "./ApplianceKit";

const VIEW_W = 360;
const VIEW_H = 344;
const BEAT_MS = 820;

const CLOUDFLARE = makeRect(86, 14, 188, 36);
const ISP_ZONE = makeRect(24, 72, 312, 74);
const ISP1 = makeRect(42, 96, 118, 36);
const ISP2 = makeRect(200, 96, 118, 36);
const SITE_ZONE = makeRect(24, 174, 312, 156);
const APPLIANCE = makeRect(86, 200, 188, 38);
const LAN = makeRect(86, 276, 188, 34);

type Phase =
	"idle" | "to-appliance" | "to-isp" | "to-cloudflare" | "done" | "failed";

export default function ApplianceUplinkHA(_props: DiagramFallbackProps) {
	return (
		<Diagram label="Uplink high availability with a single Cloudflare One Appliance connected to two ISPs. Toggle ISP 1 or ISP 2 offline and send traffic to see load balancing across both IPsec tunnels or failover to the remaining uplink.">
			<UplinkHABody />
		</Diagram>
	);
}

function UplinkHABody() {
	const ctx = useDiagramOrDefault("ApplianceUplinkHA");
	const [isp1Up, setIsp1Up] = useState(true);
	const [isp2Up, setIsp2Up] = useState(true);
	const [phase, setPhase] = useState<Phase>("idle");
	const [runId, setRunId] = useState(0);

	const running =
		phase === "to-appliance" || phase === "to-isp" || phase === "to-cloudflare";

	const anyUp = isp1Up || isp2Up;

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
			phase === "to-appliance"
				? anyUp
					? "to-isp"
					: "failed"
				: phase === "to-isp"
					? "to-cloudflare"
					: "done";

		const timer = setTimeout(() => setPhase(next), BEAT_MS);
		return () => clearTimeout(timer);
	}, [
		phase,
		running,
		anyUp,
		ctx.playing,
		ctx.reducedMotion,
		ctx.visible,
		ctx.tabVisible,
	]);

	const status =
		phase === "failed"
			? "Traffic dropped: both ISP uplinks offline"
			: phase === "done"
				? isp1Up && isp2Up
					? "Load-balanced across ISP 1 & ISP 2"
					: `Delivered via ${isp1Up ? "ISP 1" : "ISP 2"}`
				: isp1Up && isp2Up
					? "Dual uplinks active (load-balanced)"
					: isp1Up
						? "Failover: ISP 1 active, ISP 2 offline"
						: isp2Up
							? "Failover: ISP 2 active, ISP 1 offline"
							: "Both uplinks offline";

	const sendTraffic = () => {
		setRunId((n) => n + 1);
		if (ctx.reducedMotion) {
			setPhase(anyUp ? "done" : "failed");
		} else {
			setPhase("to-appliance");
		}
	};

	const wan1From = edgePoint(APPLIANCE, "top", 0.25);
	const wan2From = edgePoint(APPLIANCE, "top", 0.75);
	const cf1To = edgePoint(CLOUDFLARE, "bottom", 0.25);
	const cf2To = edgePoint(CLOUDFLARE, "bottom", 0.75);

	return (
		<WeldCanvas
			width={VIEW_W}
			height={VIEW_H}
			liveStatus={status}
			controls={
				<Toolbar status={status}>
					<LabeledButton
						ariaLabel={isp1Up ? "Take ISP 1 offline" : "Bring ISP 1 online"}
						onClick={() => {
							setIsp1Up((v) => !v);
							setPhase("idle");
						}}
						disabled={running}
					>
						{isp1Up ? "Fail ISP 1" : "Restore ISP 1"}
					</LabeledButton>
					<LabeledButton
						ariaLabel={isp2Up ? "Take ISP 2 offline" : "Bring ISP 2 online"}
						onClick={() => {
							setIsp2Up((v) => !v);
							setPhase("idle");
						}}
						disabled={running}
					>
						{isp2Up ? "Fail ISP 2" : "Restore ISP 2"}
					</LabeledButton>
					<LabeledButton
						ariaLabel="Send traffic from LAN to Cloudflare"
						onClick={sendTraffic}
						disabled={running}
						highlight
					>
						Send traffic
					</LabeledButton>
				</Toolbar>
			}
		>
			<ZoneBox rect={ISP_ZONE} label="Internet" />
			<ZoneBox rect={SITE_ZONE} label="Site network" />

			{/* Tunnel 1: Appliance -> ISP 1 -> Cloudflare */}
			<Connector
				from={wan1From}
				to={edgePoint(ISP1, "bottom")}
				fromSide="top"
				toSide="bottom"
				active={isp1Up}
				ghost={!isp1Up}
			/>
			<Connector
				from={edgePoint(ISP1, "top")}
				to={cf1To}
				fromSide="top"
				toSide="bottom"
				active={isp1Up}
				ghost={!isp1Up}
			/>

			{/* Tunnel 2: Appliance -> ISP 2 -> Cloudflare */}
			<Connector
				from={wan2From}
				to={edgePoint(ISP2, "bottom")}
				fromSide="top"
				toSide="bottom"
				active={isp2Up}
				ghost={!isp2Up}
			/>
			<Connector
				from={edgePoint(ISP2, "top")}
				to={cf2To}
				fromSide="top"
				toSide="bottom"
				active={isp2Up}
				ghost={!isp2Up}
			/>

			{/* LAN -> Appliance */}
			<Connector
				from={edgePoint(LAN, "top")}
				to={edgePoint(APPLIANCE, "bottom")}
				straight
				active={phase === "to-appliance" || phase === "done"}
			/>

			<Caption x={VIEW_W / 2} y={164} anchor="middle" size={8}>
				2 IPsec tunnels
			</Caption>

			<LabelCard
				rect={CLOUDFLARE}
				label="Cloudflare"
				active={anyUp}
				fontSize={10}
			/>
			<LabelCard
				rect={ISP1}
				label="ISP 1"
				active={isp1Up}
				ghost={!isp1Up}
				fontSize={9}
			/>
			<LabelCard
				rect={ISP2}
				label="ISP 2"
				active={isp2Up}
				ghost={!isp2Up}
				fontSize={9}
			/>
			<LabelCard
				rect={APPLIANCE}
				label="CF One Appliance"
				active
				fontSize={9}
			/>
			<LabelCard rect={LAN} label="Local network (LAN)" fontSize={9} />

			{!isp1Up && <FailureMark x={ISP1.cx} y={ISP1.t - 10} />}
			{!isp2Up && <FailureMark x={ISP2.cx} y={ISP2.t - 10} />}
			{phase === "failed" && (
				<FailureMark x={APPLIANCE.cx} y={APPLIANCE.t - 12} />
			)}

			{!ctx.reducedMotion && phase === "to-appliance" && (
				<PacketPulse
					key={`${runId}-lan`}
					path={linePath(edgePoint(LAN, "top"), edgePoint(APPLIANCE, "bottom"))}
					ms={BEAT_MS}
				/>
			)}
			{!ctx.reducedMotion && phase === "to-isp" && (
				<>
					{isp1Up && (
						<PacketPulse
							key={`${runId}-isp1`}
							path={linePath(wan1From, edgePoint(ISP1, "bottom"))}
							ms={BEAT_MS}
						/>
					)}
					{isp2Up && (
						<PacketPulse
							key={`${runId}-isp2`}
							path={linePath(wan2From, edgePoint(ISP2, "bottom"))}
							ms={BEAT_MS}
						/>
					)}
				</>
			)}
			{!ctx.reducedMotion && phase === "to-cloudflare" && (
				<>
					{isp1Up && (
						<PacketPulse
							key={`${runId}-cf1`}
							path={linePath(edgePoint(ISP1, "top"), cf1To)}
							ms={BEAT_MS}
						/>
					)}
					{isp2Up && (
						<PacketPulse
							key={`${runId}-cf2`}
							path={linePath(edgePoint(ISP2, "top"), cf2To)}
							ms={BEAT_MS}
						/>
					)}
				</>
			)}
		</WeldCanvas>
	);
}
