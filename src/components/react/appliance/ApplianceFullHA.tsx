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

export interface ApplianceFullHAProps extends DiagramFallbackProps {
	topology: "single-isp" | "dual-isp";
}

type ApplianceId = 1 | 2;
type Phase =
	"idle" | "to-appliance" | "to-isp" | "to-cloudflare" | "done" | "failed";

const VIEW_W = 380;
const VIEW_H = 384;
const BEAT_MS = 820;

const CLOUDFLARE = makeRect(96, 14, 188, 36);
const ISP_ZONE = makeRect(20, 72, 340, 72);
const ISP1 = makeRect(40, 96, 124, 36);
const ISP2 = makeRect(216, 96, 124, 36);
const SITE_ZONE = makeRect(20, 178, 340, 192);
const APP1 = makeRect(28, 206, 130, 38);
const APP2 = makeRect(222, 206, 130, 38);
const LAN_SWITCH = makeRect(70, 314, 240, 38);

function resolveActive(
	current: ApplianceId | null,
	app1Healthy: boolean,
	app2Healthy: boolean,
): ApplianceId | null {
	// No preemption: keep current active appliance if it is still healthy.
	if (current === 1 && app1Healthy) return 1;
	if (current === 2 && app2Healthy) return 2;
	if (app1Healthy) return 1;
	if (app2Healthy) return 2;
	return null;
}

export default function ApplianceFullHA({ topology }: ApplianceFullHAProps) {
	const label =
		topology === "single-isp"
			? "Full HA with two Cloudflare One Appliances and one ISP per appliance. Toggle appliances or ISPs offline to see active/passive failover without preemption across the two IPsec tunnels."
			: "Full HA with two Cloudflare One Appliances and dual ISPs per appliance (four IPsec tunnels total). Toggle appliances or ISPs offline to see single-ISP resilience without device failover and active/passive failover on appliance outage.";

	return (
		<Diagram label={label}>
			<FullHABody topology={topology} />
		</Diagram>
	);
}

function FullHABody({ topology }: { topology: "single-isp" | "dual-isp" }) {
	const ctx = useDiagramOrDefault(`ApplianceFullHA-${topology}`);
	const isDual = topology === "dual-isp";

	const [app1Up, setApp1Up] = useState(true);
	const [app2Up, setApp2Up] = useState(true);
	const [isp1Up, setIsp1Up] = useState(true);
	const [isp2Up, setIsp2Up] = useState(true);
	const [activeApp, setActiveApp] = useState<ApplianceId | null>(1);
	const [phase, setPhase] = useState<Phase>("idle");
	const [runId, setRunId] = useState(0);

	const running =
		phase === "to-appliance" || phase === "to-isp" || phase === "to-cloudflare";

	const applyState = (
		nextApp1: boolean,
		nextApp2: boolean,
		nextIsp1: boolean,
		nextIsp2: boolean,
	) => {
		const h1 = nextApp1 && (isDual ? nextIsp1 || nextIsp2 : nextIsp1);
		const h2 = nextApp2 && (isDual ? nextIsp1 || nextIsp2 : nextIsp2);
		setActiveApp((prev) => resolveActive(prev, h1, h2));
		setPhase("idle");
	};

	const toggleApp1 = () => {
		const next = !app1Up;
		setApp1Up(next);
		applyState(next, app2Up, isp1Up, isp2Up);
	};
	const toggleApp2 = () => {
		const next = !app2Up;
		setApp2Up(next);
		applyState(app1Up, next, isp1Up, isp2Up);
	};
	const toggleIsp1 = () => {
		const next = !isp1Up;
		setIsp1Up(next);
		applyState(app1Up, app2Up, next, isp2Up);
	};
	const toggleIsp2 = () => {
		const next = !isp2Up;
		setIsp2Up(next);
		applyState(app1Up, app2Up, isp1Up, next);
	};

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
				? activeApp != null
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
		activeApp,
		ctx.playing,
		ctx.reducedMotion,
		ctx.visible,
		ctx.tabVisible,
	]);

	// Active uplinks for the currently active appliance
	const useIsp1 =
		activeApp === 1 ? isp1Up : activeApp === 2 ? isDual && isp1Up : false;
	const useIsp2 =
		activeApp === 2 ? isp2Up : activeApp === 1 ? isDual && isp2Up : false;

	const status =
		phase === "failed"
			? "Traffic dropped: no healthy active path"
			: activeApp == null
				? "Site offline: no healthy appliance path"
				: phase === "done"
					? useIsp1 && useIsp2
						? `Appliance ${activeApp} load-balanced across ISP 1 & ISP 2`
						: `Appliance ${activeApp} delivered via ${useIsp1 ? "ISP 1" : "ISP 2"}`
					: `Appliance ${activeApp} active · Appliance ${activeApp === 1 ? 2 : 1} ${
							(activeApp === 1 ? app2Up : app1Up) ? "passive" : "offline"
						}`;

	const sendTraffic = () => {
		setRunId((n) => n + 1);
		if (ctx.reducedMotion) {
			setPhase(activeApp != null ? "done" : "failed");
		} else {
			setPhase("to-appliance");
		}
	};

	// Connection endpoints
	const cfLeft = edgePoint(CLOUDFLARE, "bottom", 0.28);
	const cfRight = edgePoint(CLOUDFLARE, "bottom", 0.72);

	const app1Top = edgePoint(APP1, "top", isDual ? 0.35 : 0.5);
	const app1TopCross = edgePoint(APP1, "top", 0.72);
	const app2TopCross = edgePoint(APP2, "top", 0.28);
	const app2Top = edgePoint(APP2, "top", isDual ? 0.65 : 0.5);

	const isp1BottomMain = edgePoint(ISP1, "bottom", isDual ? 0.35 : 0.5);
	const isp1BottomCross = edgePoint(ISP1, "bottom", 0.72);
	const isp2BottomCross = edgePoint(ISP2, "bottom", 0.28);
	const isp2BottomMain = edgePoint(ISP2, "bottom", isDual ? 0.65 : 0.5);

	const swLeft = edgePoint(LAN_SWITCH, "top", 0.26);
	const swRight = edgePoint(LAN_SWITCH, "top", 0.74);

	const activeRect = activeApp === 1 ? APP1 : APP2;
	const activeSwPt = activeApp === 1 ? swLeft : swRight;

	return (
		<WeldCanvas
			width={VIEW_W}
			height={VIEW_H}
			liveStatus={status}
			controls={
				<Toolbar status={status}>
					<LabeledButton
						ariaLabel={app1Up ? "Fail Appliance 1" : "Restore Appliance 1"}
						onClick={toggleApp1}
						disabled={running}
					>
						{app1Up ? "Fail App 1" : "Restore App 1"}
					</LabeledButton>
					<LabeledButton
						ariaLabel={app2Up ? "Fail Appliance 2" : "Restore Appliance 2"}
						onClick={toggleApp2}
						disabled={running}
					>
						{app2Up ? "Fail App 2" : "Restore App 2"}
					</LabeledButton>
					<LabeledButton
						ariaLabel={isp1Up ? "Fail ISP 1" : "Restore ISP 1"}
						onClick={toggleIsp1}
						disabled={running}
					>
						{isp1Up ? "Fail ISP 1" : "Restore ISP 1"}
					</LabeledButton>
					<LabeledButton
						ariaLabel={isp2Up ? "Fail ISP 2" : "Restore ISP 2"}
						onClick={toggleIsp2}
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
			<ZoneBox rect={SITE_ZONE} label="Site network (HA pair)" />

			{/* ISP -> Cloudflare */}
			<Connector
				from={edgePoint(ISP1, "top")}
				to={cfLeft}
				fromSide="top"
				toSide="bottom"
				active={useIsp1}
				ghost={!isp1Up || !useIsp1}
			/>
			<Connector
				from={edgePoint(ISP2, "top")}
				to={cfRight}
				fromSide="top"
				toSide="bottom"
				active={useIsp2}
				ghost={!isp2Up || !useIsp2}
			/>

			{/* Appliance -> ISP tunnels */}
			{/* App 1 -> ISP 1 */}
			<Connector
				from={app1Top}
				to={isp1BottomMain}
				straight
				active={activeApp === 1 && isp1Up}
				ghost={!(activeApp === 1 && isp1Up)}
			/>
			{/* App 2 -> ISP 2 */}
			<Connector
				from={app2Top}
				to={isp2BottomMain}
				straight
				active={activeApp === 2 && isp2Up}
				ghost={!(activeApp === 2 && isp2Up)}
			/>

			{/* Dual-ISP cross tunnels */}
			{isDual && (
				<>
					{/* App 1 -> ISP 2 */}
					<Connector
						from={app1TopCross}
						to={isp2BottomCross}
						straight
						active={activeApp === 1 && isp2Up}
						ghost={!(activeApp === 1 && isp2Up)}
					/>
					{/* App 2 -> ISP 1 */}
					<Connector
						from={app2TopCross}
						to={isp1BottomCross}
						straight
						active={activeApp === 2 && isp1Up}
						ghost={!(activeApp === 2 && isp1Up)}
					/>
				</>
			)}

			<Caption x={VIEW_W / 2} y={168} anchor="middle" size={8}>
				{isDual ? "4 IPsec tunnels" : "2 IPsec tunnels"}
			</Caption>

			{/* Heartbeat link between appliances */}
			<line
				x1={APP1.r}
				y1={APP1.cy}
				x2={APP2.l}
				y2={APP2.cy}
				stroke="currentColor"
				strokeWidth={1.25}
				strokeDasharray="3 3"
				className="text-neutral-400 dark:text-neutral-600"
				opacity={app1Up && app2Up ? 0.9 : 0.3}
			/>
			<Caption x={VIEW_W / 2} y={APP1.cy - 6} anchor="middle" size={7}>
				Heartbeat
			</Caption>

			{/* Appliances -> LAN switch */}
			<Connector
				from={edgePoint(APP1, "bottom")}
				to={swLeft}
				fromSide="bottom"
				toSide="top"
				active={activeApp === 1}
				ghost={activeApp !== 1}
			/>
			<Connector
				from={edgePoint(APP2, "bottom")}
				to={swRight}
				fromSide="bottom"
				toSide="top"
				active={activeApp === 2}
				ghost={activeApp !== 2}
			/>

			{/* Cards */}
			<LabelCard
				rect={CLOUDFLARE}
				label="Cloudflare"
				active={activeApp != null}
				fontSize={10}
			/>
			<LabelCard
				rect={ISP1}
				label="ISP 1"
				active={useIsp1}
				ghost={!isp1Up}
				fontSize={9}
			/>
			<LabelCard
				rect={ISP2}
				label="ISP 2"
				active={useIsp2}
				ghost={!isp2Up}
				fontSize={9}
			/>
			<LabelCard
				rect={APP1}
				label="Appliance 1"
				active={activeApp === 1}
				ghost={!app1Up}
				fontSize={9}
			/>
			<LabelCard
				rect={APP2}
				label="Appliance 2"
				active={activeApp === 2}
				ghost={!app2Up}
				fontSize={9}
			/>
			<LabelCard
				rect={LAN_SWITCH}
				label="LAN switch (same L2 VLAN)"
				fontSize={9}
			/>

			{/* Active / Passive / Offline captions */}
			<Caption x={APP1.l} y={APP1.b + 14} size={8}>
				{!app1Up ? "Offline" : activeApp === 1 ? "Active" : "Passive"}
			</Caption>
			<Caption x={APP2.r} y={APP2.b + 14} anchor="end" size={8}>
				{!app2Up ? "Offline" : activeApp === 2 ? "Active" : "Passive"}
			</Caption>

			{!isp1Up && <FailureMark x={ISP1.cx} y={ISP1.t - 10} />}
			{!isp2Up && <FailureMark x={ISP2.cx} y={ISP2.t - 10} />}
			{!app1Up && <FailureMark x={APP1.cx} y={APP1.t - 10} />}
			{!app2Up && <FailureMark x={APP2.cx} y={APP2.t - 10} />}
			{phase === "failed" && (
				<FailureMark x={LAN_SWITCH.cx} y={LAN_SWITCH.t - 12} />
			)}

			{/* Packet pulses */}
			{!ctx.reducedMotion && phase === "to-appliance" && activeApp != null && (
				<PacketPulse
					key={`${runId}-lan`}
					path={linePath(activeSwPt, edgePoint(activeRect, "bottom"))}
					ms={BEAT_MS}
				/>
			)}
			{!ctx.reducedMotion && phase === "to-isp" && activeApp != null && (
				<>
					{useIsp1 && (
						<PacketPulse
							key={`${runId}-isp1`}
							path={linePath(
								activeApp === 1 ? app1Top : app2TopCross,
								activeApp === 1 ? isp1BottomMain : isp1BottomCross,
							)}
							ms={BEAT_MS}
						/>
					)}
					{useIsp2 && (
						<PacketPulse
							key={`${runId}-isp2`}
							path={linePath(
								activeApp === 2 ? app2Top : app1TopCross,
								activeApp === 2 ? isp2BottomMain : isp2BottomCross,
							)}
							ms={BEAT_MS}
						/>
					)}
				</>
			)}
			{!ctx.reducedMotion && phase === "to-cloudflare" && (
				<>
					{useIsp1 && (
						<PacketPulse
							key={`${runId}-cf1`}
							path={linePath(edgePoint(ISP1, "top"), cfLeft)}
							ms={BEAT_MS}
						/>
					)}
					{useIsp2 && (
						<PacketPulse
							key={`${runId}-cf2`}
							path={linePath(edgePoint(ISP2, "top"), cfRight)}
							ms={BEAT_MS}
						/>
					)}
				</>
			)}
		</WeldCanvas>
	);
}
