
# ReCircuit 

**Know what's inside. Reuse what you can. Recycle the rest.**

ReCircuit is an AI-powered electronics reuse and e-waste awareness platform that helps people understand what is inside their unwanted electronics, identify components that may still be useful, and find appropriate places to responsibly dispose of the rest.

Using Google's Gemini AI, ReCircuit analyzes electronic devices, identifies their components, and provides guidance on what may be worth recovering and what should be recycled or handled through specialized disposal services.

---

## The Problem

Electronic waste is a growing environmental challenge. Many discarded devices contain components that may still be useful, but people often do not know what those components are, what they do, or whether they can be recovered.

As a result, potentially reusable electronics are often thrown away alongside components that require proper recycling or disposal.

ReCircuit aims to make this process easier by helping people understand their electronics and make more informed decisions about reuse and responsible disposal.

## Supporting Sustainable Cities

ReCircuit can help cities move toward a more sustainable, circular economy by making electronics reuse and responsible disposal easier for residents.

By helping people identify components that may still be useful and find appropriate e-waste collection locations, ReCircuit encourages less unnecessary waste, better resource recovery, and more responsible recycling habits.

Rather than treating unwanted electronics as garbage, cities can encourage residents to see them as valuable resources that may have a second life. This supports broader municipal sustainability goals by promoting reuse, reducing improper e-waste disposal, and improving public awareness of responsible electronics recycling.

---

## How It Works

### 1. Scan Your Device

Upload a photograph or use your camera to scan an electronic device.

ReCircuit uses Google's Gemini AI to analyze the image and identify the device.

The scan can help identify:

- Device type.
- Manufacturer and model, when recognizable.
- Visible electronic components.
- Components that are likely to be present inside the device.
- The general purpose and function of identified components.

Recognized components can be highlighted with bounding boxes, making it easier to understand the different parts of a device.

### 2. Understand Its Components

After scanning, ReCircuit provides a breakdown of the device and its components.

Users can explore individual components, learn what they do, and understand their potential value for reuse.

The analysis distinguishes between components identified directly from the uploaded image and components inferred to be inside the device.

### 3. Determine What Can Be Reused or Disposed Of

Not every component should be treated the same way.

ReCircuit helps users understand which parts may be suitable for recovery and which should be sent through appropriate recycling or disposal channels.

The analysis considers:

- **Potentially reusable components:** Parts that may be worth recovering for another use.
- **Components for recycling:** Parts that are unsuitable for reuse and should be handled through an appropriate e-waste facility.
- **Potentially hazardous components:** Items that may require specialized handling and should not be casually dismantled or discarded.

The goal is to help users recover useful electronics while ensuring that unsuitable or potentially hazardous materials are handled responsibly.

AI-generated recommendations are suggestions, not guarantees that a component is functional or safe to remove.

### 4. Find E-Waste Collection Locations

For electronics and components that cannot be reused, ReCircuit helps users find nearby e-waste collection and recycling locations.

Using Google Maps, users can explore suggested drop-off locations and find potential facilities where they can responsibly dispose of their unwanted electronics.

This gives users a practical next step after scanning their device: finding an appropriate place to take their electronic waste.

Collection policies vary between facilities. Users should confirm accepted materials, operating hours, and drop-off requirements before visiting.

---

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React 19, TypeScript |
| Build Tool | Vite |
| Backend | Python, FastAPI |
| AI and Image Analysis | Google Gemini API |
| AI Integration | Google GenAI SDK |
| Mapping and Location Discovery | Google Maps |
| Data Storage | SQLite |
| Data Formats | JSON |

## Project Structure

```text
ReCircuit/
├── frontend/
│   ├── src/
│   └── public/
├── backend/
│   ├── app/
│   │   ├── models.py
│   │   └── services/
│   └── data/
├── docs/
│   └── SPEC.md
└── dev.sh
```

### Frontend

The React frontend handles the user interface, device scanning experience, component information, and presentation of disposal locations.

### Backend

The FastAPI backend handles API requests, AI-powered image analysis, and communication between the frontend and external services.

### AI Image Analysis

The backend uses Google's Gemini API to analyze uploaded device images and return structured identification results.

### Data Storage

Device, component, and related reference information is stored in JSON files. SQLite is used for runtime data storage.

---

## Getting Started

### Requirements

- Python
- [uv](https://docs.astral.sh/uv/)
- [Node.js](https://nodejs.org/) 22.22 or newer
- npm
- A Google Gemini API key for AI-powered scanning
- Internet access for external services and location information

### 1. Clone the Repository

```bash
git clone https://github.com/Aaru1801/recircuit.git
cd recircuit
```

### 2. Install Backend Dependencies

```bash
cd backend
uv sync
cd ..
```

### 3. Install Frontend Dependencies

```bash
cd frontend
npm install
cd ..
```

### 4. Run the Application

From the repository root, run:

```bash
./dev.sh
```

This starts the frontend and backend development servers.

| Service | Address |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:8000 |

Open the application in your browser:

**http://localhost:5173**

---

## Gemini API Configuration

ReCircuit uses Google's Gemini API for AI-powered device and component identification.

To configure the API, copy the example environment file:

```bash
cp backend/.env.example backend/.env
```

Add your API key:

```env
GEMINI_API_KEY=your_api_key_here
```

Restart the backend after updating the environment file.

The application uses `gemini-4-hydrogen` by default. You can override the model configuration using:

```env
GEMINI_MODEL=your_model_name
GEMINI_FALLBACK_MODEL=gemini-flash-latest
```

### Running Without an API Key

The bundled sample scan can be used without a Gemini API key.

However, AI-powered image analysis requires a valid API key.

---

## Testing

### Backend Tests

```bash
cd backend
uv run pytest -q
```

### Frontend Build and Lint

```bash
cd frontend
npm run build
npx oxlint
```

---

## Responsible Electronics Reuse

ReCircuit is designed to encourage responsible electronics reuse and recycling.

A few important considerations:

- **Safety first:** Some electronics contain hazardous materials or components that require specialized handling. Do not attempt to dismantle potentially hazardous devices based solely on AI-generated guidance.
- **Verify component information:** AI identification may be inaccurate. Confirm important component details before attempting to recover or reuse anything.
- **Reuse responsibly:** Identifying a component does not guarantee that it is functional or safe to reuse. Further inspection and appropriate testing may be necessary.
- **Dispose of electronics properly:** Components that cannot be reused should be taken to an appropriate collection or recycling facility.
- **Check facility requirements:** Accepted items, drop-off policies, and operating hours can change. Confirm these details with the facility before visiting.

ReCircuit is intended as an informational tool and does not replace professional electronics assessment or certified recycling services.

---

## Built at Hack the Ridge 2026

**Theme:** City Sustainability

**Project:** ReCircuit

**Repository:** [github.com/Aaru1801/recircuit](https://github.com/Aaru1801/recircuit)

ReCircuit explores how AI can make electronics reuse and responsible e-waste disposal more accessible, helping people understand what they have before throwing it away.
