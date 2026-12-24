import "./BrowseReceipts.css";

import React, { useEffect, useState } from "react";

import axios from "axios";

const EMPTY_FILTERS = { item: "", from: "", to: "", min: "", max: "" };

const formatPounds = (pence) => `£${(pence / 100).toFixed(2)}`;

const formatDate = (date) => {
	const [year, month, day] = String(date).split("-");
	// Show malformed dates from older data as they are
	if (!day) return String(date);
	return `${day}/${month}/${year}`;
};

const buildParams = ({ item, from, to, min, max }) => {
	const params = {};
	if (item.trim()) params.item = item.trim();
	if (from) params.from = from;
	if (to) params.to = to;
	// The API works in pence
	if (min !== "") params.min = Math.round(Number(min) * 100);
	if (max !== "") params.max = Math.round(Number(max) * 100);
	return params;
};

const BrowseReceipts = () => {
	const [filters, setFilters] = useState(EMPTY_FILTERS);
	// null until the first response arrives
	const [receipts, setReceipts] = useState(null);
	const [error, setError] = useState("");

	// Refetch shortly after the filters stop changing
	useEffect(() => {
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const response = await axios.get("/api/receipts", {
					params: buildParams(filters),
					signal: controller.signal,
				});
				setReceipts(response.data.receipts);
				setError("");
			} catch (err) {
				if (axios.isCancel(err)) return;
				console.error("Failed to fetch receipts:", err);
				setError(err.response?.data?.message || "Could not load receipts.");
			}
		}, 250);

		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [filters]);

	const handleFilterChange = (e) => {
		const { name, value } = e.target;
		setFilters((prev) => ({ ...prev, [name]: value }));
	};

	const hasFilters = Object.values(filters).some((value) => value !== "");
	const searchTerm = filters.item.trim().toLowerCase();

	const renderResults = () => {
		if (error) {
			return (
				<p className="browse-receipts-error" role="alert">
					{error}
				</p>
			);
		}
		if (receipts === null) return <p>Loading receipts…</p>;
		if (receipts.length === 0) {
			return (
				<p>
					{hasFilters
						? "No receipts match these filters."
						: "No receipts have been added yet."}
				</p>
			);
		}

		const totalPence = receipts.reduce((sum, r) => sum + r.total_amount, 0);

		return (
			<>
				<p>
					{receipts.length} {receipts.length === 1 ? "receipt" : "receipts"},{" "}
					{formatPounds(totalPence)} in total
				</p>
				{receipts.map((receipt) => (
					<details key={receipt.id} className="browse-receipts-receipt">
						<summary>
							<span>{formatDate(receipt.date)}</span>
							<span className="browse-receipts-count">
								{receipt.items.length}{" "}
								{receipt.items.length === 1 ? "item" : "items"}
							</span>
							<strong>{formatPounds(receipt.total_amount)}</strong>
						</summary>
						<ul>
							{receipt.items.map((item) => (
								<li
									key={item.id}
									className={
										searchTerm && item.name.toLowerCase().includes(searchTerm)
											? "browse-receipts-match"
											: undefined
									}
								>
									<span>{item.name}</span>
									<span>{formatPounds(item.price)}</span>
								</li>
							))}
						</ul>
					</details>
				))}
			</>
		);
	};

	return (
		<div className="browse-receipts-container">
			<h1 className="browse-receipts-header">Browse Receipts</h1>
			<div className="browse-receipts-filters">
				<label className="browse-receipts-item-filter">
					Item
					<input
						type="search"
						name="item"
						placeholder="Item name contains…"
						value={filters.item}
						onChange={handleFilterChange}
					/>
				</label>
				<label>
					From date
					<input
						type="date"
						name="from"
						max={filters.to || undefined}
						value={filters.from}
						onChange={handleFilterChange}
					/>
				</label>
				<label>
					To date
					<input
						type="date"
						name="to"
						min={filters.from || undefined}
						value={filters.to}
						onChange={handleFilterChange}
					/>
				</label>
				<label>
					Min total (£)
					<input
						type="number"
						name="min"
						min="0"
						step="0.01"
						value={filters.min}
						onChange={handleFilterChange}
					/>
				</label>
				<label>
					Max total (£)
					<input
						type="number"
						name="max"
						min="0"
						step="0.01"
						value={filters.max}
						onChange={handleFilterChange}
					/>
				</label>
			</div>
			<button
				type="button"
				disabled={!hasFilters}
				onClick={() => setFilters(EMPTY_FILTERS)}
			>
				Clear Filters
			</button>
			<div className="browse-receipts-results">{renderResults()}</div>
		</div>
	);
};

export default BrowseReceipts;
