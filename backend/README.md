# KaamSaathi backend

This is the minimal Flask backend skeleton. It has one health route and does
not save data.

## Run it in VS Code

1. Open the project folder in VS Code.
2. Open **Terminal → New Terminal**.
3. Go to the backend folder:

   ```powershell
   cd backend
   ```

4. Create a virtual environment and install Flask:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

5. Start the server:

   ```powershell
   .\.venv\Scripts\python.exe app.py
   ```

Keep the terminal open while the server is running. Visit
<http://127.0.0.1:5000/api/health> in your browser. You should see:

```json
{"status":"ok"}
```

Press **Ctrl+C** in the terminal to stop the server.
