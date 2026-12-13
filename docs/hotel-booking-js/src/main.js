// Wiring: the only app file that names internal code.
//
// node src/main.js           -> the normal demo
// node src/main.js --race    -> two guests book the same room at the same moment

import { EmailNotificationSender } from "./notifications/internal.js";
import { BookingService, DateRange, Guest } from "./reservations/index.js";
import { InMemoryReservationStore } from "./reservations/internal.js";
import { Room } from "./rooms/index.js";
import { InMemoryRoomCatalog } from "./rooms/internal.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const R7 = new Room("R7", "Standard");
const R8 = new Room("R8", "Deluxe");
const MAYA = new Guest("Maya", "maya@example.com");
const OMAR = new Guest("Omar", "omar@example.com");
const NORA = new Guest("Nora", "nora@example.com");

const nov = (checkIn, checkOut) =>
  new DateRange(`2026-11-${String(checkIn).padStart(2, "0")}`, `2026-11-${String(checkOut).padStart(2, "0")}`);

const names = (rooms) => rooms.map((room) => room.number).join(", ");

async function runDemo() {
  const store = new InMemoryReservationStore();
  const sender = new EmailNotificationSender();
  const service = new BookingService(new InMemoryRoomCatalog([R7, R8]), store, sender);

  console.log(`Free rooms 12-14 Nov: ${names(await service.findFreeRooms(nov(12, 14)))}`);
  console.log(`Maya books R7 12-14 Nov: ${await service.reserve(MAYA, R7, nov(12, 14))}`);
  console.log(`Omar books R7 13-15 Nov: ${await service.reserve(OMAR, R7, nov(13, 15))}`);
  console.log(`Nora books R7 14-16 Nov: ${await service.reserve(NORA, R7, nov(14, 16))}`);
  console.log(`Omar books R8 15-15 Nov: ${await service.reserve(OMAR, R8, nov(15, 15))}`);
  console.log(`Free rooms 12-14 Nov: ${names(await service.findFreeRooms(nov(12, 14)))}`);
  console.log(`Maya cancels R101: ${await service.cancel("R101")}`);
  console.log(`Free rooms 12-14 Nov: ${names(await service.findFreeRooms(nov(12, 14)))}`);
  console.log(`Confirmation emails sent: ${sender.sent}`);
}

async function runRace() {
  const store = new InMemoryReservationStore();
  // Each request now spends half a second between checking and saving.
  const service = new BookingService(new InMemoryRoomCatalog([R7, R8]), store, new EmailNotificationSender(), 500);
  const stay = nov(12, 14);

  console.log("Maya and Omar both book R7 for 12-14 Nov at the same moment...");
  const mayaRequest = service.reserve(MAYA, R7, stay);
  await sleep(100); // Omar clicks a moment after Maya
  const omarRequest = service.reserve(OMAR, R7, stay);
  const [maya, omar] = await Promise.all([mayaRequest, omarRequest]);

  console.log(`Maya: ${maya}`);
  console.log(`Omar: ${omar}`);
  const confirmed = store.countConfirmed(R7, stay);
  console.log(`Confirmed reservations for R7 on 12-14 Nov: ${confirmed}`);
  console.log(confirmed > 1
    ? "Double booking! Both requests checked before either one saved."
    : "Only one guest has R7.");
}

await (process.argv.includes("--race") ? runRace() : runDemo());
