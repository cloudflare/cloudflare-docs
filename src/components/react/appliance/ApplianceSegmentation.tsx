"use client";

import { useState } from "react";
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
import { FailureMark, ZoneBox } from "./ApplianceKit";

type Scenario = "cloud" | "intra" | "inter";

const SCENARIO_OPTIONS = [
	{ id: "cloud", label: "Internet / Site 2" },
	{ id: "intra", label: "Intra-segment" },
	{ id: "inter", label: "Inter-segment" },
] as const;

const VIEW_W = 420;
const VIEW_H = 396;

const CLOUDFLARE = makeRect(24, 14, 210, 36);
const SITE2 = makeRect(272, 14, 124, 36);
const INTERNET = makeRect(24, 78, 210, 34);

const SITE1_ZONE = makeRect(16, 134, 388, 248);
const FIREWALL = makeRect(136, 158, 166, 36);

const SEG1_ZONE = makeRect(28, 222, 232, 146);
const APPLIANCE = makeRect(62, 244, 164, 36);
const SUBNET_A = makeRect(40, 306, 96, 34);
const SUBNET_B = makeRect(152, 306, 96, 34);

const SEG2_ZONE = makeRect(274, 222, 118, 146);
const SEG2_LAN = makeRect(284, 306, 98, 34);

export default function ApplianceSegmentation(_props: DiagramFallbackProps) {
	return (
		<Diagram label="Local network segmentation with Cloudflare One Appliance south of an on-premises firewall. Switch scenarios to inspect Internet and Site 2 connectivity through Cloudflare, intra-segment traffic between Subnet A and Subnet B (blocked by default unless allowed via local hairpin ACL), and inter-segment isolation between Segment 1 and Segment 2.">
			<SegmentationBody />
		</Diagram>
	);
}

function SegmentationBody() {
	useDiagramOrDefault("ApplianceSegmentation");
	const [scenario, setScenario] = useState<Scenario>("cloud");
	const [allowHairpin, setAllowHairpin] = useState(false);

	const status =
		scenario === "cloud"
			? "Segment 1 tunnels via Firewall to Cloudflare & Site 2"
			: scenario === "intra"
				? allowHairpin
					? "Intra-segment: local ACL hairpins Subnet A ↔ Subnet B on LAN ports"
					: "Intra-segment: Subnet A ↔ Subnet B blocked by default"
				: "Inter-segment: inbound WAN traffic blocked (Segment 2 ✕ Segment 1)";

	const fwToAppFrom = edgePoint(FIREWALL, "bottom", 0.3);
	const fwToAppTo = edgePoint(APPLIANCE, "top");
	const fwToSeg2From = edgePoint(FIREWALL, "bottom", 0.78);
	const fwToSeg2To = edgePoint(SEG2_LAN, "top");

	const appToAFrom = edgePoint(APPLIANCE, "bottom", 0.28);
	const appToBFrom = edgePoint(APPLIANCE, "bottom", 0.72);

	return (
		<WeldCanvas
			width={VIEW_W}
			height={VIEW_H}
			liveStatus={status}
			controls={
				<Toolbar status={status}>
					<Tabs
						options={SCENARIO_OPTIONS}
						active={scenario}
						onChange={setScenario}
						ariaLabel="Segmentation traffic scenario"
					/>
					{scenario === "intra" && (
						<LabeledButton
							ariaLabel={
								allowHairpin
									? "Block intra-segment hairpin ACL"
									: "Allow intra-segment hairpin ACL"
							}
							onClick={() => setAllowHairpin((v) => !v)}
							highlight={!allowHairpin}
						>
							{allowHairpin ? "Block ACL" : "Allow hairpin ACL"}
						</LabeledButton>
					)}
				</Toolbar>
			}
		>
			<ZoneBox rect={SITE1_ZONE} label="Site 1" />
			<ZoneBox
				rect={SEG1_ZONE}
				label="Segment 1"
				active={scenario !== "inter"}
			/>
			<ZoneBox
				rect={SEG2_ZONE}
				label="Segment 2"
				active={scenario === "inter"}
			/>

			{/* Cloudflare <-> Site 2 */}
			<Connector
				from={edgePoint(CLOUDFLARE, "right")}
				to={edgePoint(SITE2, "left")}
				straight
				active={scenario === "cloud"}
				ghost={scenario !== "cloud"}
			/>

			{/* Internet <-> Cloudflare */}
			<Connector
				from={edgePoint(INTERNET, "top")}
				to={edgePoint(CLOUDFLARE, "bottom")}
				straight
				active={scenario === "cloud"}
				ghost={scenario !== "cloud"}
			/>

			{/* Firewall <-> Internet */}
			<Connector
				from={edgePoint(FIREWALL, "top", 0.35)}
				to={edgePoint(INTERNET, "bottom", 0.65)}
				fromSide="top"
				toSide="bottom"
				active={scenario === "cloud"}
				ghost={scenario !== "cloud"}
			/>

			{/* Firewall <-> Appliance (IPsec tunnel passes through Firewall; WAN inbound blocked for Seg 2) */}
			<Connector
				from={fwToAppFrom}
				to={fwToAppTo}
				fromSide="bottom"
				toSide="top"
				active={scenario === "cloud"}
				ghost={scenario === "intra"}
			/>

			{/* Firewall <-> Segment 2 */}
			<Connector
				from={fwToSeg2From}
				to={fwToSeg2To}
				fromSide="bottom"
				toSide="top"
				active={scenario === "inter"}
				ghost={scenario !== "inter"}
			/>

			{/* Appliance <-> Subnet A & Subnet B */}
			<Connector
				from={appToAFrom}
				to={edgePoint(SUBNET_A, "top")}
				fromSide="bottom"
				toSide="top"
				active={scenario === "cloud" || (scenario === "intra" && allowHairpin)}
				ghost={scenario === "inter"}
			/>
			<Connector
				from={appToBFrom}
				to={edgePoint(SUBNET_B, "top")}
				fromSide="bottom"
				toSide="top"
				active={scenario === "cloud" || (scenario === "intra" && allowHairpin)}
				ghost={scenario === "inter"}
			/>

			{/* Blocked markers */}
			{scenario === "intra" && !allowHairpin && (
				<FailureMark x={APPLIANCE.cx} y={APPLIANCE.b + 12} />
			)}
			{scenario === "inter" && (
				<FailureMark x={APPLIANCE.cx} y={APPLIANCE.t - 10} />
			)}

			{/* Cards */}
			<LabelCard
				rect={CLOUDFLARE}
				label="Cloudflare"
				active={scenario === "cloud"}
				ghost={scenario !== "cloud"}
				fontSize={10}
			/>
			<LabelCard
				rect={SITE2}
				label="Site 2"
				active={scenario === "cloud"}
				ghost={scenario !== "cloud"}
				fontSize={9}
			/>
			<LabelCard
				rect={INTERNET}
				label="Internet (IPsec tunnel)"
				active={scenario === "cloud"}
				ghost={scenario !== "cloud"}
				fontSize={9}
			/>
			<LabelCard
				rect={FIREWALL}
				label="On-prem Firewall"
				active={scenario === "cloud" || scenario === "inter"}
				fontSize={9}
			/>
			<LabelCard
				rect={APPLIANCE}
				label="CF One Appliance"
				active={scenario !== "inter"}
				fontSize={9}
			/>
			<LabelCard
				rect={SUBNET_A}
				label="Subnet A"
				active={scenario !== "inter"}
				fontSize={9}
			/>
			<LabelCard
				rect={SUBNET_B}
				label="Subnet B"
				active={scenario !== "inter"}
				fontSize={9}
			/>
			<LabelCard
				rect={SEG2_LAN}
				label="LAN"
				active={scenario === "inter"}
				ghost={scenario !== "inter"}
				fontSize={9}
			/>

			{scenario === "intra" && (
				<Caption x={APPLIANCE.cx} y={358} anchor="middle" size={7.5}>
					{allowHairpin
						? "Local hairpin (no cloud trombone)"
						: "LAN-to-LAN blocked"}
				</Caption>
			)}
			{scenario === "inter" && (
				<Caption x={APPLIANCE.cx} y={236} anchor="middle" size={7.5}>
					No inbound WAN
				</Caption>
			)}
		</WeldCanvas>
	);
}
