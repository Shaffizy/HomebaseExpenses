import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eraser, PenLine, Trash2, Upload } from "lucide-react";
import toast from "../lib/notifications";
import { api, errorMessage } from "../lib/api";
import { ErrorState, Spinner } from "./ui";

const CANVAS_WIDTH = 600;
const CANVAS_HEIGHT = 200;

export function SignatureSettings() {
    const client = useQueryClient();
    const [mode, setMode] = useState("draw");
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState("");
    const previewUrl = useRef("");
    const [hasDrawing, setHasDrawing] = useState(false);
    const [isDrawing, setIsDrawing] = useState(false);
    const canvasRef = useRef(null);
    const lastPointRef = useRef(null);
    const [password, setPassword] = useState("");
    const [inputKey, setInputKey] = useState(0);

    const query = useQuery({
        queryKey: ["own-signature"],
        queryFn: async () => (await api.get("/auth/signature")).data,
    });

    useEffect(() => () => {
        if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    }, []);

    const selectFile = (selected) => {
        if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
        previewUrl.current = selected ? URL.createObjectURL(selected) : "";
        setPreview(previewUrl.current);
        setFile(selected);
    };

    const clearPad = () => {
        const canvas = canvasRef.current;
        if (canvas) {
            const ctx = canvas.getContext("2d");
            ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
        lastPointRef.current = null;
        setHasDrawing(false);
        setIsDrawing(false);
    };

    const clearAll = () => {
        selectFile(null);
        clearPad();
        setPassword("");
        setInputKey((key) => key + 1);
    };

    const canvasPoint = (event) => {
        const canvas = canvasRef.current;
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) * canvas.width) / rect.width,
            y: ((event.clientY - rect.top) * canvas.height) / rect.height,
        };
    };

    const startStroke = (event) => {
        if (busy) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        event.preventDefault();
        canvas.setPointerCapture?.(event.pointerId);
        const point = canvasPoint(event);
        const ctx = canvas.getContext("2d");
        ctx.strokeStyle = "#111827";
        ctx.fillStyle = "#111827";
        ctx.lineWidth = 2.8;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.arc(point.x, point.y, 1.4, 0, Math.PI * 2);
        ctx.fill();
        lastPointRef.current = point;
        setIsDrawing(true);
        setHasDrawing(true);
    };

    const moveStroke = (event) => {
        if (!isDrawing || busy) return;
        const canvas = canvasRef.current;
        if (!canvas || !lastPointRef.current) return;
        event.preventDefault();
        const next = canvasPoint(event);
        const ctx = canvas.getContext("2d");
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 2.8;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
        ctx.lineTo(next.x, next.y);
        ctx.stroke();
        lastPointRef.current = next;
    };

    const endStroke = (event) => {
        if (!isDrawing) return;
        const canvas = canvasRef.current;
        if (canvas && canvas.hasPointerCapture?.(event.pointerId)) {
            canvas.releasePointerCapture(event.pointerId);
        }
        lastPointRef.current = null;
        setIsDrawing(false);
    };

    const canvasToFile = () =>
        new Promise((resolve, reject) => {
            const canvas = canvasRef.current;
            if (!canvas) {
                reject(new Error("Signature pad is unavailable."));
                return;
            }
            canvas.toBlob((blob) => {
                if (!blob) {
                    reject(new Error("Could not export drawn signature."));
                    return;
                }
                resolve(new File([blob], "drawn-signature.png", { type: "image/png" }));
            }, "image/png");
        });

    const save = useMutation({
        mutationFn: async () => {
            const uploadFile = mode === "draw" ? await canvasToFile() : file;
            const body = new FormData();
            body.append("file", uploadFile);
            body.append("current_password", password);
            return (await api.post("/auth/signature", body)).data;
        },
        onSuccess: (data) => {
            client.setQueryData(["own-signature"], data);
            clearAll();
            toast.success("Signature saved");
        },
        onError: (error) => toast.error(errorMessage(error)),
    });

    const remove = useMutation({
        mutationFn: () => api.delete("/auth/signature", { data: { current_password: password } }),
        onSuccess: () => {
            client.setQueryData(["own-signature"], { signature_data: "" });
            clearAll();
            toast.success("Signature removed");
        },
        onError: (error) => toast.error(errorMessage(error)),
    });

    const busy = save.isPending || remove.isPending;
    if (query.isLoading) return <Spinner />;
    if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />;

    const savedImage = query.data?.signature_data;
    const canSubmit = Boolean(password) && !busy && (mode === "draw" ? hasDrawing : Boolean(file));

    return (
        <section className="max-w-xl">
            <h2 className="mb-1 text-lg font-semibold">Electronic signature</h2>
            <p className="mb-4 text-sm text-black/55">
                Draw your signature or upload a PNG/JPEG image to attach to expense tickets you submit, review, or approve.
            </p>

            <div className="mb-5">
                <p className="mb-2 text-xs font-bold uppercase tracking-normal text-black/45">
                    {mode === "upload" && preview ? "Selected signature preview" : "Saved signature"}
                </p>
                {mode === "upload" && preview ? (
                    <div className="flex h-32 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white p-4">
                        <img src={preview} alt="Selected signature preview" className="max-h-full max-w-full object-contain" />
                    </div>
                ) : savedImage ? (
                    <div className="flex h-32 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white p-4">
                        <img src={savedImage} alt="Saved electronic signature" className="max-h-full max-w-full object-contain" />
                    </div>
                ) : (
                    <p className="rounded-lg border border-dashed border-[var(--color-line)] bg-white/70 px-4 py-6 text-center text-sm text-black/50">
                        No signature saved yet.
                    </p>
                )}
            </div>

            <div className="mb-5 inline-flex rounded-full border border-[var(--color-line)] bg-white p-1 shadow-sm" role="tablist" aria-label="Signature capture mode">
                <button
                    type="button"
                    role="tab"
                    aria-selected={mode === "draw"}
                    onClick={() => setMode("draw")}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold transition ${
                        mode === "draw" ? "bg-[var(--color-ink)] text-white shadow-sm" : "text-black/60 hover:text-[var(--color-ink)]"
                    }`}
                >
                    <PenLine size={15} />Draw signature
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={mode === "upload"}
                    onClick={() => setMode("upload")}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold transition ${
                        mode === "upload" ? "bg-[var(--color-ink)] text-white shadow-sm" : "text-black/60 hover:text-[var(--color-ink)]"
                    }`}
                >
                    <Upload size={15} />Upload image
                </button>
            </div>

            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (canSubmit) save.mutate();
                }}
                className="space-y-5"
            >
                <fieldset disabled={busy} className="space-y-5">
                    {mode === "draw" ? (
                        <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <label htmlFor="signature-pad" className="text-sm font-semibold">
                                    Sign inside the box below
                                </label>
                                <button
                                    type="button"
                                    disabled={!hasDrawing || busy}
                                    onClick={clearPad}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-line)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-linen)] disabled:opacity-40"
                                >
                                    <Eraser size={14} />Clear pad
                                </button>
                            </div>
                            <div className="relative">
                                <canvas
                                    id="signature-pad"
                                    ref={canvasRef}
                                    width={CANVAS_WIDTH}
                                    height={CANVAS_HEIGHT}
                                    onPointerDown={startStroke}
                                    onPointerMove={moveStroke}
                                    onPointerUp={endStroke}
                                    onPointerCancel={endStroke}
                                    aria-label="Electronic signature drawing pad"
                                    className="h-44 w-full cursor-crosshair touch-none rounded-lg border border-[var(--color-line)] bg-white shadow-inner"
                                />
                                {!hasDrawing && (
                                    <span className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-dashed border-black/15 pb-1 text-center text-xs text-black/35">
                                        Draw your signature with mouse, trackpad, or touch
                                    </span>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div>
                            <label htmlFor="signature-file" className="mb-2 block text-sm font-semibold">
                                Signature image (PNG or JPEG, up to 1 MB)
                            </label>
                            <input
                                key={inputKey}
                                id="signature-file"
                                type="file"
                                accept="image/png,image/jpeg"
                                onChange={(event) => {
                                    const selected = event.target.files?.[0];
                                    if (selected && (selected.size > 1024 * 1024 || !["image/png", "image/jpeg"].includes(selected.type))) {
                                        toast.error("Choose a PNG or JPEG image up to 1 MB.");
                                        event.target.value = "";
                                        selectFile(null);
                                        return;
                                    }
                                    selectFile(selected ?? null);
                                }}
                                className="w-full text-sm"
                            />
                        </div>
                    )}

                    <div>
                        <label htmlFor="signature-password" className="mb-2 block text-sm font-semibold">
                            Current password
                        </label>
                        <input
                            id="signature-password"
                            type="password"
                            autoComplete="current-password"
                            maxLength={1024}
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            className="w-full rounded-lg border border-[var(--color-line)] bg-white px-3 py-3 text-sm"
                        />
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <button
                            type="submit"
                            disabled={!canSubmit}
                            className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rust)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                        >
                            {mode === "draw" ? <PenLine size={16} /> : <Upload size={16} />}
                            {save.isPending ? "Saving..." : "Save signature"}
                        </button>
                        {savedImage && (
                            <button
                                type="button"
                                disabled={!password || busy}
                                onClick={() => {
                                    if (window.confirm("Remove your saved signature? Existing records will keep their signature.")) {
                                        remove.mutate();
                                    }
                                }}
                                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-line)] px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-50"
                            >
                                <Trash2 size={16} />
                                {remove.isPending ? "Removing..." : "Remove"}
                            </button>
                        )}
                    </div>
                </fieldset>
            </form>
        </section>
    );
}
