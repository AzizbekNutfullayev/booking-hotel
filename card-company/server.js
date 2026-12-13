import http from "node:http";

const charges = new Map();
let nextId = 1;

const send = (res, status, body) => {
    res.writeHead(status, {
        "Content-Type": "application/json"
    });
    res.end(JSON.stringify(body));
};

const readBody = (req) => new Promise((resolve) => {
    let text = "";

    req.on("data", (chunk) => {
        text += chunk;
    });

    req.on("end", () => {
        try {
            resolve(JSON.parse(text || "{}"));
        } catch {
            resolve({});
        }
    });
});

const server = http.createServer(async(req, res) => {

    // Card company unavailable
    if (process.env.CARD_DOWN === "1") {
        return send(res, 503, { error: "down" });
    }

    const url = new URL(req.url, "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean);

    // CREATE CHARGE
    if (
        req.method === "POST" &&
        parts.length === 1 &&
        parts[0] === "charges"
    ) {
        const {
            key,
            amountEur,
            guestEmail = ""
        } = await readBody(req);

        if (!key) {
            return send(res, 400, {
                error: "key required"
            });
        }

        // Idempotency
        if (charges.has(key)) {
            return send(res, 200, {
                chargeId: charges.get(key).chargeId,
                repeated: true
            });
        }

        // Decline payment
        if (guestEmail.includes("decline")) {
            return send(res, 402, {
                error: "declined"
            });
        }

        const charge = {
            chargeId: `ch_${nextId++}`,
            amountEur,
            guestEmail,
            refunded: false
        };

        charges.set(key, charge);

        return send(res, 201, {
            chargeId: charge.chargeId
        });
    }

    // GET CHARGE
    if (
        req.method === "GET" &&
        parts.length === 2 &&
        parts[0] === "charges"
    ) {
        const charge = charges.get(parts[1]);

        if (!charge) {
            return send(res, 404, {
                error: "no such charge"
            });
        }

        return send(res, 200, charge);
    }

    // REFUND CHARGE
    if (
        req.method === "POST" &&
        parts.length === 3 &&
        parts[0] === "charges" &&
        parts[2] === "refund"
    ) {
        const charge = charges.get(parts[1]);

        if (!charge) {
            return send(res, 404, {
                error: "no such charge"
            });
        }

        if (charge.guestEmail.includes("norefund")) {
            return send(res, 409, {
                error: "refund refused"
            });
        }

        charge.refunded = true;

        return send(res, 200, {
            refunded: true
        });
    }

    // HEALTH CHECK
    if (
        req.method === "GET" &&
        url.pathname === "/health"
    ) {
        return send(res, 200, {
            ok: true
        });
    }

    return send(res, 404, {
        error: "not found"
    });

});

// PORT
const port = process.env.CARD_PORT ?
    Number(process.env.CARD_PORT) :
    5090;

server.listen(port, () => {
    console.log(
        `Card company listening on http://localhost:${port}`
    );
});