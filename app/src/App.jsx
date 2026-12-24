import "./App.css";

import {
	NavLink,
	Route,
	BrowserRouter as Router,
	Routes,
} from "react-router-dom";

import AddReceipt from "./pages/AddReceipt";
import BrowseReceipts from "./pages/BrowseReceipts";

const App = () => {
	return (
		<Router>
			<div className="app-layout">
				<nav className="app-nav">
					<NavLink to="/" end>
						Add Receipt
					</NavLink>
					<NavLink to="/receipts">Browse Receipts</NavLink>
				</nav>
				<Routes>
					<Route path="/" element={<AddReceipt />} />
					<Route path="/receipts" element={<BrowseReceipts />} />
				</Routes>
			</div>
		</Router>
	);
};

export default App;
