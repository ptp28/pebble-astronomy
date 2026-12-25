// Runs on the phone. Sends the watch:
//   LABEL     what to show under the time: "location" or "timezone"
//   LOCATION  "latitude,longitude", or "unavailable" (for example if permission was denied)
// In time zone mode the location is never looked up or sent. Otherwise it goes only to
// the watch: the app declares no Internet permission.

function getLabel() {
	return localStorage.getItem("label") === "timezone" ? "timezone" : "location";
}

function send(message, retries) {
	Pebble.sendAppMessage(message, null, function () {
		if (retries > 0)
			setTimeout(function () { send(message, retries - 1); }, 1000);
		else
			console.log("Could not reach the watch");
	});
}

function update() {
	if (getLabel() === "timezone") {
		send({ LABEL: "timezone" }, 3);
		return;
	}

	function sendLocation(location) {
		// The setting may have changed during the lookup.
		if (getLabel() === "location")
			send({ LABEL: "location", LOCATION: location }, 0);
	}

	navigator.geolocation.getCurrentPosition(
		function (position) {
			sendLocation(position.coords.latitude.toFixed(2) + "," + position.coords.longitude.toFixed(2));
		},
		function (error) {
			console.log("Location unavailable: " + error.message);
			sendLocation("unavailable");
		},
		{ enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 }
	);
}

Pebble.addEventListener("ready", update);
Pebble.addEventListener("appmessage", update);

// Messages from the settings page, config.html
Pebble.addEventListener("configmessage", function (event) {
	var message = event.data || {};
	if (message.type === "set") {
		localStorage.setItem("label", message.label === "timezone" ? "timezone" : "location");
		update();
	}
	event.respond({ label: getLabel() });
});
