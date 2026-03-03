# Lexi - AI English Tutor 🇬🇧🇺🇦

Lexi is an interactive AI-powered English language teacher designed specifically for Ukrainian speakers. It features live voice conversation, real-time error correction, and adaptive difficulty levels.

## Features

- **Voice Interaction**: Talk to Lexi naturally using your microphone.
- **Wake Word Activation**: Start a session by saying "Hi Lexi" or "Hey Lexi".
- **Real-time Corrections**: Lexi highlights grammar and vocabulary mistakes in the chat with detailed explanations in Ukrainian.
- **Accent Lab**: Get feedback on your pronunciation with IPA transcriptions and mouth positioning tips.
- **Persistent Memory**: Lexi remembers your level, past mistakes, and conversation history across sessions.
- **Multiple Learning Modes**: Free Talk, Roleplay, Interview Prep, Q&A, and Level Check.
- **Export History**: Download your full lesson history as a text file.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS
- **AI Engine**: Google Gemini 2.5 Flash (Live API)
- **Audio**: Web Audio API for real-time PCM streaming

## Setup Instructions

1. **Clone the repository**:
   ```bash
   git clone https://github.com/YOUR_USERNAME/lexi-ai-tutor.git
   cd lexi-ai-tutor
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure API Key**:
   - Create a `.env` file in the root directory.
   - Add your Gemini API key: `VITE_GEMINI_API_KEY=your_key_here`
   - Get your key from [Google AI Studio](https://aistudio.google.com/app/apikey).

4. **Run the app**:
   ```bash
   npm run dev
   ```

## License

MIT
