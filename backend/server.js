const express = require("express");
const db = require("./database/db");

const app = express();
app.use(express.json());

// Upper bound for any single amount (£1,000,000 in pence). Keeps sums well
// inside the integer range that can be read back from SQLite.
const MAX_PENCE = 100_000_000;
const MAX_NAME_LENGTH = 255;

const isValidDate = (value) => {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		return false;
	}
	// Reject impossible dates such as 2026-02-30, which Date rolls over
	const parsed = new Date(`${value}T00:00:00Z`);
	return (
		!Number.isNaN(parsed.getTime()) &&
		parsed.toISOString().slice(0, 10) === value
	);
};

// Returns an error message, or null if the receipt is valid
const validateReceipt = ({ date, total_amount, items }) => {
	if (!isValidDate(date)) {
		return "Invalid date. Use YYYY-MM-DD format.";
	}
	if (
		!Number.isInteger(total_amount) ||
		total_amount < 0 ||
		total_amount > MAX_PENCE
	) {
		return "Invalid total. Use a whole number of pence, up to £1,000,000.";
	}
	if (!Array.isArray(items)) {
		return "Invalid items. Expected a list.";
	}
	for (const item of items) {
		const name = item?.name;
		if (
			typeof name !== "string" ||
			!name.trim() ||
			name.length > MAX_NAME_LENGTH
		) {
			return `Invalid item name. Use 1 to ${MAX_NAME_LENGTH} characters.`;
		}
		// Negative prices are allowed for discounts and refunds
		if (!Number.isInteger(item.price) || Math.abs(item.price) > MAX_PENCE) {
			return "Invalid item price. Use a whole number of pence, up to £1,000,000.";
		}
	}
	return null;
};

// GET /api/items - return unique items with latest price for autocomplete
app.get("/api/items", (req, res) => {
	try {
		const rows = db
			.prepare(
				`SELECT i.item_name, i.item_price
			 FROM items i
			 WHERE i.id = (
				 SELECT i2.id
				 FROM items i2
				 WHERE i2.item_name = i.item_name
				 ORDER BY i2.id DESC
				 LIMIT 1
			 )
			 ORDER BY i.item_name ASC`,
			)
			.all();

		const items = rows.map((row) => ({
			name: row.item_name,
			price: row.item_price,
		}));

		res.json({ items });
	} catch (error) {
		console.error(error);
		return res.status(500).json({ message: "Internal server error." });
	}
});

// GET /api/monthly?m=MM&y=YYYY - return total spend for a given month
app.get("/api/monthly", (req, res) => {
	const { m, y } = req.query;

	if (!m) {
		return res
			.status(400)
			.json({ message: "Query parameter 'm' is required (01-12)." });
	}

	if (!y) {
		return res
			.status(400)
			.json({ message: "Query parameter 'y' is required (YYYY)." });
	}

	const monthNumber = Number.parseInt(m, 10);
	if (Number.isNaN(monthNumber) || monthNumber < 1 || monthNumber > 12) {
		return res
			.status(400)
			.json({ message: "Invalid month. Use a value from 01 to 12." });
	}

	if (!/^\d{4}$/.test(String(y))) {
		return res.status(400).json({ message: "Invalid year. Use YYYY format." });
	}

	const month = String(monthNumber).padStart(2, "0");
	const year = String(y);

	try {
		const row = db
			.prepare(
				`SELECT COALESCE(SUM(total_amount), 0) AS total_spend
		FROM receipts
		WHERE strftime('%m', date) = ?
		AND strftime('%Y', date) = ?`,
			)
			.get(month, year);

		res.json({ month, year, total_spend: row.total_spend });
	} catch (error) {
		console.error(error);
		return res.status(500).json({ message: "Internal server error." });
	}
});

// GET /api/receipts - list receipts with their items, newest first.
// Optional filters: item (name contains), from/to (YYYY-MM-DD, inclusive),
// min/max (total in pence, inclusive)
app.get("/api/receipts", (req, res) => {
	const { item, from, to, min, max } = req.query;
	const conditions = [];
	const params = [];

	for (const [name, value, operator] of [
		["from", from, ">="],
		["to", to, "<="],
	]) {
		if (!value) continue;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
			return res
				.status(400)
				.json({ message: `Invalid '${name}' date. Use YYYY-MM-DD format.` });
		}
		conditions.push(`r.date ${operator} ?`);
		params.push(String(value));
	}

	for (const [name, value, operator] of [
		["min", min, ">="],
		["max", max, "<="],
	]) {
		if (!value) continue;
		if (!/^\d+$/.test(String(value))) {
			return res.status(400).json({
				message: `Invalid '${name}' total. Use a non-negative amount.`,
			});
		}
		conditions.push(`r.total_amount ${operator} ?`);
		params.push(Number(value));
	}

	if (item) {
		// Match in a subquery so matching receipts still return all their items
		conditions.push(
			`EXISTS (
				SELECT 1 FROM items m
				WHERE m.receipt_id = r.id
				AND instr(lower(m.item_name), lower(?)) > 0
			)`,
		);
		params.push(String(item));
	}

	const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

	try {
		const rows = db
			.prepare(
				`SELECT r.id, r.date, r.total_amount,
				i.id AS item_id, i.item_name, i.item_price
			FROM receipts r
			LEFT JOIN items i ON i.receipt_id = r.id
			${where}
			ORDER BY r.date DESC, r.id DESC, i.id ASC`,
			)
			.all(...params);

		const receipts = [];
		for (const row of rows) {
			let receipt = receipts.at(-1);
			if (receipt?.id !== row.id) {
				receipt = {
					id: row.id,
					date: row.date,
					total_amount: row.total_amount,
					items: [],
				};
				receipts.push(receipt);
			}
			if (row.item_id !== null) {
				receipt.items.push({
					id: row.item_id,
					name: row.item_name,
					price: row.item_price,
				});
			}
		}

		res.json({ receipts });
	} catch (error) {
		console.error(error);
		return res.status(500).json({ message: "Internal server error." });
	}
});

// POST /api/receipts - Add a new receipt and related items
app.post("/api/receipts", (req, res) => {
	const receipt = req.body ?? {};
	const invalid = validateReceipt(receipt);
	if (invalid) {
		return res.status(400).json({ message: invalid });
	}

	const { date, total_amount, items } = receipt;

	// All or nothing, so a failure can't leave a receipt without its items
	db.exec("BEGIN");
	try {
		const receiptId = db
			.prepare("INSERT INTO receipts (date, total_amount) VALUES (?, ?)")
			.run(date, total_amount).lastInsertRowid;

		const itemStmt = db.prepare(
			"INSERT INTO items (receipt_id, item_name, item_price) VALUES (?, ?, ?)",
		);

		items.forEach(({ name, price }) => {
			itemStmt.run(receiptId, name, price);
		});

		db.exec("COMMIT");
	} catch (error) {
		if (db.isTransaction) db.exec("ROLLBACK");
		throw error;
	}

	res.status(201).json({ message: "Receipt added successfully" });
});

// Log the details, but only send clients a generic message.
// Express recognises error handlers by their four arguments.
app.use((error, req, res, next) => {
	if (res.headersSent) return next(error);

	const status = error.status ?? 500;
	if (status >= 400 && status < 500) {
		return res.status(status).json({ message: "Invalid request." });
	}
	console.error(error);
	res.status(500).json({ message: "Internal server error." });
});

const PORT = process.env.PORT ?? 5000;
const HOST = process.env.HOST ?? "127.0.0.1";
app.listen(PORT, HOST, () =>
	console.log(`Server running on http://${HOST}:${PORT}`),
);
