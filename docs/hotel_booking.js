// Room class
class Room {
    constructor(id, type) {
        this.id = id;
        this.type = type;
    }
}

// Reservation class
class Reservation {
    constructor(id, guestName, roomId, checkIn, checkOut) {
        this.id = id;
        this.guestName = guestName;
        this.roomId = roomId;
        this.checkIn = checkIn;
        this.checkOut = checkOut;
        this.status = "Confirmed";
    }
}

// Create hotel rooms
const rooms = [
    new Room("R7", "Standard"),
    new Room("R8", "Deluxe")
];

// Test
console.log(rooms);