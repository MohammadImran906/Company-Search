# 🏢 Company Search – Intelligent Indian Company Directory

**Company Search** is a lightweight, responsive, client-side web application designed to make searching and exploring Indian company records faster and easier. It allows users to find companies using registered names, former names, and Corporate Identification Numbers (CIN), even when search queries contain spelling mistakes or incomplete information.

Built with vanilla JavaScript, HTML5, and CSS3, the application features intelligent fuzzy matching, dynamic filtering, relevance-based sorting, and an intuitive user interface without requiring a backend server or external database.

---

## ✨ Key Features

### 🔍 1. Intelligent Company Search
- Search companies using their registered names.
- Search using previously registered or former company names.
- Find companies using their Corporate Identification Number (CIN).
- Supports partial and incomplete search queries.
- Fuzzy matching algorithm helps identify companies despite spelling mistakes.
- Relevance-based matching prioritizes the most appropriate results.

### 🧠 2. Advanced Fuzzy Matching
The application uses a custom search-scoring mechanism to improve search accuracy.

It supports:
- Exact name matching.
- Prefix-based matching.
- Partial name matching.
- Token-based matching.
- Approximate spelling matching using Levenshtein distance.
- Former company name matching.
- Exact, prefix, contains, and fuzzy CIN matching.

### 🎛️ 3. Dynamic Filtering
Narrow down company results using:
- **State Filter:** Filter companies by their registered state.
- **Company Status Filter:** Filter by Active, Strike Off, Under Liquidation, or Amalgamated status.
- **Reset Filters:** Clear applied filters and restore the default results.

### 📊 4. Flexible Sorting
Organize search results using different sorting options:
- Relevance – Most relevant matches first.
- Name (A–Z) – Alphabetical sorting.
- Newest Incorporated – Recently incorporated companies first.
- Oldest Incorporated – Earlier incorporated companies first.

### 🏢 5. Detailed Company Information
Each company result displays relevant information, including:
- Registered Company Name
- Corporate Identification Number (CIN)
- Company Status
- Registered State
- Incorporation Date
- Paid-up Capital
- Former Company Name (where available)

### ⚡ 6. Enhanced User Experience
- Real-time search with debounced input handling.
- Search result highlighting.
- Copy CIN directly to clipboard.
- Show More Companies pagination.
- Active filter indicators with individual removal options.
- Search state synchronization with URL query parameters.
- Keyboard shortcut `/` to focus the search field.
- `Escape` key to clear the search query.
- Responsive layouts for desktop and mobile devices.

---

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| HTML5 | Application structure and semantic markup |
| CSS3 | Responsive styling, layouts, and UI design |
| JavaScript (Vanilla JS) | Search logic, filtering, sorting, and DOM manipulation |
| JSON | Structured company data |
| CSV | Tabular company dataset |
| Google Fonts (DM Sans) | Typography |

**No frontend frameworks or backend dependencies are required.**

---

## 📁 Project Structure

```text
Company-Search/
│
├── Company_Search/
│   │
│   ├── app.js
│   ├── data.js
│   ├── index.html
│   ├── styles.css
│   │
│   ├── companies.csv
│   ├── companies.json
│   ├── response.json
│   │
│   ├── shot-desktop.png
│   ├── shot-mobile.png
│   ├── shot-search.png
│   ├── shot-nomatch.png
│   │
│   └── site.zip
│
└── README.md
```

---

## ⚙️ How It Works

The application follows a client-side architecture that processes company records directly in the browser.

**1. Data Initialization**

Company records are loaded through `data.js` and exposed to the application using a global JavaScript data object.

**2. Search Query Processing**

The search input is normalized by converting text to lowercase, removing unnecessary special characters, and tokenizing the query.

**3. Intelligent Matching**

The search engine evaluates company records against the query using multiple matching techniques, including exact matching, prefix matching, token similarity, fuzzy matching, and Levenshtein distance.

**4. Filtering and Sorting**

Matching records are filtered according to the selected state and company status, then sorted using the selected sorting preference.

**5. Dynamic Rendering**

The application dynamically generates company result cards, highlights matching text, displays relevant company details, and loads additional results when requested.

---

## 🚀 Getting Started

Follow these steps to run the project locally.

### Prerequisites

- Git installed on your system.
- A modern web browser (Chrome, Firefox, Edge, etc.).
- Visual Studio Code (recommended).

### 1. Clone the Repository

```bash
git clone https://github.com/MohammadImran906/Company-Search.git
```

### 2. Navigate to the Project Directory

```bash
cd Company-Search/Company_Search
```

### 3. Run the Application

**Option 1: Using Visual Studio Code**

1. Open the project folder in VS Code.
2. Open `index.html`.
3. Right-click and select **Open with Live Server**.

**Option 2: Direct Browser Execution**

Simply open the `index.html` file in your preferred web browser.

No package installation, build process, or backend configuration is required.

---

## 📸 Application Screenshots

### Desktop View

![Company Search Desktop](./Company_Search/shot-desktop.png)

### Mobile View

![Company Search Mobile](./Company_Search/shot-mobile.png)

### Search Results

![Company Search Results](./Company_Search/shot-search.png)

### No Match Found

![Company Search No Match](./Company_Search/shot-nomatch.png)

---

## 📂 Dataset Information

The project includes a structured dataset containing **600 sample Indian company records**.

Each record contains information such as:

| Field | Description |
|---|---|
| company_number | Corporate Identification Number |
| name | Registered company name |
| old_name | Previously registered company name |
| state | Registered state |
| incorporated | Incorporation date |
| status | Current sample company status |
| paid_up_capital_inr | Paid-up capital in INR |

**Note:** The included company records are fictional sample data intended for demonstration and testing purposes. They should not be treated as verified official company records.

---

## 🎯 Project Objectives

- Build an intelligent company directory with efficient search capabilities.
- Implement fuzzy search to handle spelling variations and incomplete queries.
- Enable company discovery through multiple identifiers.
- Provide dynamic filtering and flexible sorting.
- Develop a responsive and user-friendly interface.
- Demonstrate practical JavaScript programming, data processing, and DOM manipulation skills.

---

## 🔮 Future Enhancements

Potential improvements for future versions include:

- Integration with verified official company registration data.
- Backend API integration for larger datasets.
- Database integration for persistent company records.
- Advanced search filters and custom search combinations.
- Export filtered company records to CSV or Excel.
- Company profile pages with additional information.
- Improved search performance for large-scale datasets.
- Automated dataset updates.

---

## 👨‍💻 Developer

**Mohammad Imran**

B.Tech Computer Science Engineering Student | Python Developer | AI/ML & Backend Development Enthusiast

- GitHub: [@MohammadImran906](https://github.com/MohammadImran906)
- Project Repository: [Company-Search](https://github.com/MohammadImran906/Company-Search)

---

⭐ If you find this project interesting, consider giving the repository a star!

**Built with ❤️ using HTML, CSS, and JavaScript.**
