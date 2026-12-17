"""Read-only metadata scan. Select a folder interactively or supply one path."""

import os
import json
import argparse
import stat
from pathlib import Path
from datetime import datetime


def scan(source, output, english=False):
    base = Path(source).expanduser().resolve(strict=True)
    if not base.is_dir():
        raise ValueError("Choose a folder or drive." if english else "Выберите каталог или диск.")
    folders = [base]
    count = 0
    skipped = 0
    # Write records as they come. Keep only the directory queue in memory.
    with open(output, "x", encoding="utf-8") as out:
        out.write(
            '{"orbit":1,"name":'
            + json.dumps(base.name or base.drive or "/")
            + ',"rows":['
        )

        def record(data):
            nonlocal count
            if count:
                out.write(",\n")
            json.dump(data, out, ensure_ascii=True)
            count += 1
            if count % 20000 == 0:
                print(count, "items" if english else "объектов")

        dest = Path(output).resolve()
        while folders:
            current = folders.pop()
            try:
                with os.scandir(current) as listing:
                    for entry in listing:
                        try:
                            path = Path(entry.path)
                            if path == dest:
                                continue
                            info = entry.stat(follow_symlinks=False)
                            if (
                                stat.S_ISLNK(info.st_mode)
                                or getattr(info, "st_file_attributes", 0) & 1024
                            ):
                                skipped += 1
                                continue
                            key = path.relative_to(base).as_posix()
                            if stat.S_ISDIR(info.st_mode):
                                if os.path.ismount(path):
                                    skipped += 1
                                    continue
                                folders.append(path)
                                record([key, None, 0])
                            elif stat.S_ISREG(info.st_mode):
                                record([key, info.st_size, int(info.st_mtime * 1000)])
                            else:
                                skipped += 1
                        except OSError:
                            skipped += 1
            except OSError:
                skipped += 1
        out.write('],"skipped":' + str(skipped) + "}")
    return count, skipped


def main():
    parser = argparse.ArgumentParser(description="ORBIT · Folder snapshot / Снимок папки")
    parser.add_argument("folder", nargs="?")
    parser.add_argument("-o", "--output")
    parser.add_argument("--lang", choices=["ru","en"], default="ru", help="Interface language / Язык")
    args = parser.parse_args()
    english = args.lang == "en"
    file = "Orbit-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".json"
    if args.folder:
        print(scan(args.folder, args.output or file, english))
        print("Snapshot saved to" if english else "Снимок сохранён в", args.output or file)
    else:
        import tkinter as tk
        from tkinter import filedialog, messagebox

        app = tk.Tk()
        app.withdraw()
        source = filedialog.askdirectory(title="ORBIT · Select a folder or drive" if english else "ORBIT · Выберите папку или диск")
        if not source:
            return
        dest = filedialog.asksaveasfilename(
            title="Save new snapshot" if english else "Сохранить новый снимок", initialfile=file, defaultextension=".json"
        )
        if not dest:
            return
        try:
            total, skipped = scan(source, dest, english)
        except FileExistsError:
            messagebox.showerror("ORBIT", "This file already exists. Choose a new name." if english else "Файл уже существует. Выберите новое имя.")
        except (OSError, ValueError) as e:
            messagebox.showerror("ORBIT", str(e))
        else:
            messagebox.showinfo(
                "ORBIT",
                f"Items {total}, skipped {skipped}. Use Open in ORBIT to import the JSON file." if english else f"Объектов {total}, пропущено {skipped}. Откройте JSON в ORBIT через меню «Открыть».",
            )


if __name__ == "__main__":
    main()
