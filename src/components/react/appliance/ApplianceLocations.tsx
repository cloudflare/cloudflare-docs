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
import { Toolbar } from "../container/Transport";
import type { DiagramFallbackProps } from "../container/DiagramFallback";
import { ZoneBox } from "./ApplianceKit";

type Mode = "replace" | "north" | "south";

const MODE_OPTIONS = [
	{ id: "replace", label: "Replace CPE" },
	{ id: "north", label: "North of CPE" },
	{ id: "south", label: "South of CPE" },
] as const;

const VIEW_W = 360;
const VIEW_H = 340;

const CLOUDFLARE = makeRect(90, 14, 180, 36);
const INTERNET = makeRect(90, 80, 180, 34);
const SITE_ZONE = makeRect(28, 134, 304, 192);
const SLOT_TOP = makeRect(86, 158, 188, 36);
const SLOT_MID = makeRect(86, 218, 188, 36);
const LAN = makeRect(86, 278, 188, 34);

const STATUS_TEXT: Record<Mode, string> = {
	replace:
		"Appliance replaces the CPE and terminates the IPsec tunnel directly",
	north:
		"Appliance sits north of the existing CPE/firewall for L3–L7 LAN defense",
	south: "Appliance sits south of the CPE and tunnels through it to Cloudflare",
};

export default function ApplianceLocations(_props: DiagramFallbackProps) {
	return (
		<Diagram label="Three Cloudflare One Appliance deployment locations: replacing the CPE, north of the CPE, or south of the CPE. Switch tabs to compare where the appliance and IPsec tunnel sit relative to the existing CPE and LAN.">
			<LocationsBody />
		</Diagram>
	);
}

function LocationsBody() {
	useDiagramOrDefault("ApplianceLocations");
	const [mode, setMode] = useState<Mode>("replace");

	const showTwoDevices = mode !== "replace";
	const topIsAppliance = mode === "north";

	// In "replace" mode, Appliance sits cleanly centered in the site zone above LAN.
	const applianceRect =
		mode === "replace"
			? makeRect(86, 186, 188, 36)
			: topIsAppliance
				? SLOT_TOP
				: SLOT_MID;

	const cpeRect = topIsAppliance ? SLOT_MID : SLOT_TOP;

	return (
		<WeldCanvas
			width={VIEW_W}
			height={VIEW_H}
			liveStatus={STATUS_TEXT[mode]}
			controls={
				<Toolbar>
					<Tabs
						options={MODE_OPTIONS}
						active={mode}
						onChange={setMode}
						ariaLabel="Deployment location topology"
					/>
				</Toolbar>
			}
		>
			<ZoneBox rect={SITE_ZONE} label="Site network" />

			{/* Cloudflare <-> Internet (IPsec tunnel passes through Internet) */}
			<Connector
				from={edgePoint(CLOUDFLARE, "bottom")}
				to={edgePoint(INTERNET, "top")}
				straight
				active
			/>
			<Caption x={CLOUDFLARE.cx + 10} y={68} size={8}>
				IPsec tunnel
			</Caption>

			{showTwoDevices ? (
				<>
					{/* Internet <-> Top device */}
					<Connector
						from={edgePoint(INTERNET, "bottom")}
						to={edgePoint(SLOT_TOP, "top")}
						straight
						active
					/>
					{/* Top device <-> Bottom device */}
					<Connector
						from={edgePoint(SLOT_TOP, "bottom")}
						to={edgePoint(SLOT_MID, "top")}
						straight
						active={mode === "south"}
					/>
					{/* Bottom device <-> LAN */}
					<Connector
						from={edgePoint(SLOT_MID, "bottom")}
						to={edgePoint(LAN, "top")}
						straight
					/>
				</>
			) : (
				<>
					{/* Internet <-> Appliance */}
					<Connector
						from={edgePoint(INTERNET, "bottom")}
						to={edgePoint(applianceRect, "top")}
						straight
						active
					/>
					{/* Appliance <-> LAN */}
					<Connector
						from={edgePoint(applianceRect, "bottom")}
						to={edgePoint(LAN, "top")}
						straight
					/>
				</>
			)}

			<LabelCard rect={CLOUDFLARE} label="Cloudflare" active fontSize={10} />
			<LabelCard rect={INTERNET} label="Internet / ISP" fontSize={9} />

			{showTwoDevices && (
				<LabelCard
					rect={cpeRect}
					label="Existing CPE / Firewall"
					active={false}
					fontSize={9}
				/>
			)}

			<LabelCard
				rect={applianceRect}
				label="CF One Appliance"
				active
				fontSize={9}
			/>

			<LabelCard rect={LAN} label="Local network (LAN)" fontSize={9} />
		</WeldCanvas>
	);
}
