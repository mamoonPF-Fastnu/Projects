import google.generativeai as genai
from deep_translator import GoogleTranslator
from gtts import gTTS
import os
import platform
import asyncio
import ssl

# SSL fix for some environments
ssl._create_default_https_context = ssl._create_unverified_context

# Configure Gemini
genai.configure(api_key="AIzaSyBt2BpphomRIDA6UB3dXjWAmzmR24buP-k")
model = genai.GenerativeModel("gemini-1.5-flash")

languages = {
    1: ("English", "en"),
    2: ("Urdu", "ur"),
    3: ("Hindi", "hi"),
    4: ("Arabic", "ar"),
    5: ("French", "fr"),
    6: ("Spanish", "es"),
    7: ("German", "de"),
    8: ("Italian", "it"),
    9: ("Turkish", "tr"),
    10: ("Japanese", "ja"),
    11: ("Russian", "ru"),
    12: ("Korean", "ko"),
}

def select_language():
    print("Choose a language for Robert to speak:\n")
    for idx, (name, _) in languages.items():
        print(f"{idx}. {name}")
    while True:
        try:
            choice = int(input("\nYour choice: "))
            if choice in languages:
                return languages[choice]
            else:
                print("Invalid. Choose from the list.")
        except ValueError:
            print("Enter a valid number.")

def speak(text, lang_code):
    try:
        tts = gTTS(text=text, lang=lang_code)
        tts.save("response.mp3")

        system = platform.system()
        if system == "Windows":
            os.system("start response.mp3")
        elif system == "Darwin":
            os.system("afplay response.mp3")
        else:
            os.system("xdg-open response.mp3")
    except Exception as e:
        print(f"[TTS Error] Could not speak in '{lang_code}': {e}")

async def chatbot():
    lang_name, lang_code = select_language()

    greeting = f"Hello! I will speak in {lang_name}."
    try:
        translated_greeting = GoogleTranslator(source='auto', target=lang_code).translate(greeting)
    except Exception as e:
        translated_greeting = greeting
        print(f"[Translation Error] {e}")

    print(f"\nRobert ({lang_name}): {translated_greeting}")
    speak(translated_greeting, lang_code)

    while True:
        user_input = input("\nYou: ")
        if user_input.lower() == "exit":
            farewell = "Goodbye! Take care!"
            try:
                translated = GoogleTranslator(source='auto', target=lang_code).translate(farewell)
            except Exception as e:
                translated = farewell
                print(f"[Translation Error] {e}")
            print(f"Robert ({lang_name}): {translated}")
            speak(translated, lang_code)
            break

        try:
            response = model.generate_content(user_input)
            reply = response.text.strip()
        except Exception as e:
            print(f"[Gemini Error] {e}")
            reply = "Sorry, something went wrong."

        try:
            translated = GoogleTranslator(source='auto', target=lang_code).translate(reply)
        except Exception as e:
            print(f"[Translation Error] {e}")
            translated = reply

        print(f"\nRobert (English): {reply}")
        print(f"Robert ({lang_name}): {translated}")
        speak(translated, lang_code)

if __name__ == "__main__":
    asyncio.run(chatbot())
