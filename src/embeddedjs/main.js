import Poco from "commodetto/Poco";
import Message from "pebble/message";
import Resource from "Resource";

// The time above a half globe, with your location marked and live day and night.
//
// The slow part, finding which map pixel is under each globe pixel, runs only when
// the location changes. Each minute only the day/night boundary is recomputed.

const render = new Poco(screen);
const W = render.width;
const H = render.height;
const isRound = W === H;

const RADIUS = isRound ? 140 : 98;
const CENTER_X = W >> 1;
const CENTER_Y = H;		// the lower half of the globe is off screen
const TILT = 38 * Math.PI / 180;		// lifts the location above the globe's center
const FIRST_DY = 1;		// globe rows are counted up from the center

const MAP_WIDTH = 512;
const MAP_HEIGHT = 256;
const world = new Resource("world.bin");	// see tools/make_map.py

const REFRESH_MINUTES = 30;		// how often to ask the phone for the location
const RAD = Math.PI / 180;

const color = (r, g, b) => render.makeColor(r, g, b);
const white = color(255, 255, 255);
const haze = color(85, 170, 255);
const marker = color(255, 85, 0);

// The sky is light while the sun is up at the location, and dark otherwise.
const DAY_SKY = { background: color(170, 255, 255), time: color(0, 0, 85), place: color(0, 85, 170) };
const NIGHT_SKY = { background: color(0, 0, 0), time: white, place: color(170, 170, 170), stars: color(170, 170, 170) };
const SUNRISE_SINE = Math.sin(-0.833 * RAD);	// standard sunrise and sunset, allowing for refraction

// [water, lowland, highland, ice] for each light level
const NIGHT = [color(0, 0, 85), color(0, 85, 85), color(85, 85, 85), color(85, 85, 170)];
const TWILIGHT = [color(0, 0, 170), color(0, 85, 0), color(85, 85, 0), color(170, 170, 255)];
const DAY = [color(0, 85, 170), color(85, 170, 0), color(170, 170, 85), white];
const TWILIGHT_SINE = Math.sin(-9 * RAD);	// the sun is this far below the horizon at night

const timeFont = new render.Font("Roboto-Bold", 49);
const smallFont = new render.Font("Gothic-Bold", 18);
const GLOBE_TOP = CENTER_Y - RADIUS;
const TEXT_HEIGHT = timeFont.height + smallFont.height;
const TIME_Y = isRound ? 26 : (GLOBE_TOP - TEXT_HEIGHT) >> 1;
const PLACE_Y = TIME_Y + timeFont.height + 2;

const STARS = [[8, 12], [27, 5], [71, 7], [93, 16], [15, 44], [88, 47], [5, 33], [96, 36], [48, 3], [80, 27], [20, 25]];

let now = new Date();
let label = localStorage.getItem("label");	// "timezone", or anything else for the location
let place = readPlace();	// { latitude, longitude }, or undefined if unknown or not wanted
let view;					// unit vectors of the view, in Earth coordinates
let building;				// timer for the globe being computed

// The visible map as runs packed (start << 2 | land type), row after row. One fixed
// buffer, because many small arrays would exhaust the engine's memory.
const runs = new Uint16Array(4000);
const rowStart = new Uint16Array(RADIUS + 1);	// index in runs of each row's first run
let builtTo = FIRST_DY;		// rows below this are ready; the others are drawn as water

function readPlace() {
	if (label === "timezone")
		localStorage.removeItem("place");
	return parsePlace(localStorage.getItem("place"));
}

function parsePlace(text) {
	const parts = (text ?? "").split(",").map(Number);
	if (text && parts.length === 2 && Math.abs(parts[0]) <= 90 && Math.abs(parts[1]) <= 180)
		return { latitude: parts[0], longitude: parts[1] };
}

const halfWidth = dy => Math.floor(Math.sqrt(RADIUS * RADIUS - dy * dy));

// Points the globe so the location sits on the vertical center line, north up.
function aim() {
	// Without a location, face the wearer's time zone.
	const latitude = (place?.latitude ?? 25) * RAD;
	const longitude = (place?.longitude ?? -now.getTimezoneOffset() / 4) * RAD;
	const sinLat = Math.sin(latitude), cosLat = Math.cos(latitude);
	const sinLon = Math.sin(longitude), cosLon = Math.cos(longitude);
	const out = [cosLat * cosLon, cosLat * sinLon, sinLat];
	const north = [-sinLat * cosLon, -sinLat * sinLon, cosLat];
	const cosTilt = Math.cos(TILT), sinTilt = Math.sin(TILT);
	view = {
		right: [-sinLon, cosLon, 0],
		up: out.map((value, i) => value * sinTilt + north[i] * cosTilt),
		toward: out.map((value, i) => value * cosTilt - north[i] * sinTilt)
	};
}

function buildRow(dy) {
	const { right, up, toward } = view;
	const half = halfWidth(dy);
	const y = dy / RADIUS;
	const uy0 = up[0] * y, uy1 = up[1] * y, uy2 = up[2] * y;
	let count = rowStart[dy];
	let last = -1;
	for (let px = -half; px <= half; px++) {
		const x = px / RADIUS;
		const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
		const ex = right[0] * x + uy0 + toward[0] * z;
		const ey = right[1] * x + uy1 + toward[1] * z;
		const ez = uy2 + toward[2] * z;
		const column = ((Math.atan2(ey, ex) / Math.PI + 1) * (MAP_WIDTH / 2)) & (MAP_WIDTH - 1);
		const line = Math.min(MAP_HEIGHT - 1, (Math.acos(Math.max(-1, Math.min(1, ez))) / Math.PI * MAP_HEIGHT) | 0);
		const index = line * MAP_WIDTH + column;
		const type = (mapBytes[index >> 2] >> ((index & 3) << 1)) & 3;
		if (type !== last && count < runs.length) {
			runs[count++] = (px + half) << 2 | type;
			last = type;
		}
	}
	rowStart[dy + 1] = count;
}

const mapBytes = new Uint8Array(world);

// Computes the globe a few rows at a time so the watch stays responsive.
function buildGlobe() {
	if (building)
		clearTimeout(building);
	aim();
	builtTo = FIRST_DY;
	rowStart[FIRST_DY] = 0;
	const step = () => {
		building = undefined;
		for (let i = 0; i < 8 && builtTo < RADIUS; i++, builtTo++)
			buildRow(builtTo);
		if (builtTo < RADIUS)
			building = setTimeout(step, 1);
		else
			draw();
	};
	step();
}

// Direction of the sun in view coordinates (low-precision solar position, about 0.01 degree).
function sunDirection() {
	const days = now.getTime() / 86400000 - 10957.5;	// since 2000-01-01 12:00 UTC
	const anomaly = (357.529 + 0.98560028 * days) * RAD;
	const longitude = (280.459 + 0.98564736 * days
		+ 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
	const obliquity = 23.439 * RAD;
	const sinDeclination = Math.sin(obliquity) * Math.sin(longitude);
	const cosDeclination = Math.sqrt(1 - sinDeclination * sinDeclination);
	const ascension = Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude));
	const sidereal = ((280.46061837 + 360.98564736629 * days) % 360) * RAD;
	const overhead = ascension - sidereal;		// longitude where the sun is overhead
	const sun = [cosDeclination * Math.cos(overhead), cosDeclination * Math.sin(overhead), sinDeclination];
	const dot = v => v[0] * sun[0] + v[1] * sun[1] + v[2] * sun[2];
	return { x: dot(view.right), y: dot(view.up), z: dot(view.toward) };
}

// Adds the x positions where the sun's height crosses a level along one globe row.
// With x = r cos(t) and z = r sin(t), that is reach * cos(t - phase) = need.
function addCrossings(cuts, sun, y, half, level) {
	const r = Math.sqrt(1 - y * y);
	const reach = r * Math.sqrt(sun.x * sun.x + sun.z * sun.z);
	const need = level - sun.y * y;
	if (Math.abs(need) >= reach)
		return;
	const phase = Math.atan2(sun.z, sun.x);
	const spread = Math.acos(need / reach);
	for (const angle of [phase - spread, phase + spread]) {
		if (Math.sin(angle) > 0)
			cuts.push(Math.round(r * Math.cos(angle) * RADIUS) + half);
	}
}

function drawGlobeRow(dy, sun) {
	const ready = dy < builtTo;
	const lastRun = rowStart[dy + 1] - 1;
	const half = halfWidth(dy);
	const width = 2 * half + 1;
	const y = dy / RADIUS;
	const left = CENTER_X - half;
	const top = CENTER_Y - dy;

	const cuts = [];
	addCrossings(cuts, sun, y, half, 0);
	addCrossings(cuts, sun, y, half, TWILIGHT_SINE);
	cuts.sort((a, b) => a - b);
	cuts.push(width);

	let start = 0;
	let run = rowStart[dy];
	for (const cut of cuts) {
		const end = Math.min(cut, width);
		if (end <= start)
			continue;
		const x = ((start + end) / 2 - half) / RADIUS;
		const height = sun.x * x + sun.y * y + sun.z * Math.sqrt(Math.max(0, 1 - x * x - y * y));
		const colors = height > 0 ? DAY : (height > TWILIGHT_SINE ? TWILIGHT : NIGHT);
		while (start < end) {
			// Until the map is ready the globe is all water.
			const type = ready ? runs[run] & 3 : 0;
			const runEnd = ready && run < lastRun ? runs[run + 1] >> 2 : width;
			const stop = Math.min(end, runEnd);
			render.fillRectangle(colors[type], left + start, top, stop - start, 1);
			start = stop;
			if (stop === runEnd)
				run++;
		}
	}
}

function drawCentered(text, font, fore, y) {
	render.drawText(text, font, fore, (W - render.getTextWidth(text, font)) >> 1, y);
}

function placeText() {
	const { latitude, longitude } = place;
	return `${Math.abs(latitude).toFixed(1)}°${latitude < 0 ? "S" : "N"}  `
		+ `${Math.abs(longitude).toFixed(1)}°${longitude < 0 ? "W" : "E"}`;
}

// For example "New York  UTC-5", or just "UTC-5" if the zone has no name.
function timezoneText() {
	const minutes = -now.getTimezoneOffset();
	const size = Math.abs(minutes);
	let offset = `UTC${minutes < 0 ? "-" : "+"}${(size / 60) | 0}`;
	if (size % 60)
		offset += `:${String(size % 60).padStart(2, "0")}`;
	// Some zones, such as "UTC-5" or "Etc/GMT+5", don't name a city.
	const parts = Natives.timezoneName().split("/");
	if (parts.length < 2 || parts[0] === "Etc")
		return offset;
	return `${parts.pop().split("_").join(" ")}  ${offset}`;
}

function drawText(sky) {
	let hours = now.getHours();
	if (watch.hour12)
		hours = hours % 12 || 12;
	else
		hours = String(hours).padStart(2, "0");
	drawCentered(`${hours}:${String(now.getMinutes()).padStart(2, "0")}`, timeFont, sky.time, TIME_Y);

	const text = place ? placeText() : timezoneText();
	drawCentered(text, smallFont, sky.place, PLACE_Y);
}

function draw() {
	const sun = sunDirection();
	// The location is TILT above the center of the view.
	const sunHeight = sun.y * Math.sin(TILT) + sun.z * Math.cos(TILT);
	const sky = sunHeight > SUNRISE_SINE ? DAY_SKY : NIGHT_SKY;

	render.begin();
	render.fillRectangle(sky.background, 0, 0, W, H);
	for (const [x, y] of sky.stars ? STARS : [])
		render.fillRectangle(sky.stars, (x * W / 100) | 0, (y * H / 100) | 0, 1, 1);
	render.drawCircle(haze, CENTER_X, CENTER_Y, RADIUS + 2, 0, 360);
	for (let dy = FIRST_DY; dy < RADIUS; dy++)
		drawGlobeRow(dy, sun);
	if (place) {
		const y = CENTER_Y - Math.round(RADIUS * Math.sin(TILT));
		render.drawCircle(white, CENTER_X, y, 6, 0, 360);
		render.drawCircle(marker, CENTER_X, y, 4, 0, 360);
	}
	drawText(sky);
	render.end();
}

let canSend = false;
let answered = false;		// whether the phone has replied since launch
const message = new Message({
	keys: ["REQUEST", "LOCATION", "LABEL"],
	input: 128,
	output: 64,
	onReadable() {
		const received = this.read();
		const nextLabel = received.get("LABEL");
		answered = true;
		if (undefined !== nextLabel && nextLabel !== label) {
			label = nextLabel;
			localStorage.setItem("label", label);
			if (label === "timezone") {
				// Forget the location and face the time zone instead.
				place = undefined;
				localStorage.removeItem("place");
				buildGlobe();
			}
		}
		if (label === "timezone")
			return;

		const text = received.get("LOCATION");
		const next = parsePlace(text);
		if (!next)
			return;		// keep using the last known location, if there is one
		if (next.latitude === place?.latitude && next.longitude === place?.longitude)
			return;
		place = next;
		localStorage.setItem("place", text);
		buildGlobe();
	},
	onWritable() {
		canSend = true;
	},
	onSuspend() {
		canSend = false;
	}
});

aim();
// Also fires as soon as it is registered, which draws the first frame.
watch.addEventListener("minutechange", event => {
	const offset = now.getTimezoneOffset();
	now = event.date;
	if (!place && now.getTimezoneOffset() !== offset)
		buildGlobe();		// the globe faces the time zone, which just changed
	draw();
	if (canSend && (!answered || now.getMinutes() % REFRESH_MINUTES === 0))
		message.write(new Map([["REQUEST", 1]]));
});
buildGlobe();
