const fetch = (...args) => import('node-fetch').then(({ default: fetch }) => fetch(...args));
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 8000;
app.use(cors());
app.use(express.json());

// --- Cấu hình ---
const API_URL = 'https://wtxmd52.tele68.com/v1/txmd5/sessions';

let APP_STATE = {
    history: [],
    lastPrediction: null,
    stats: { total: 0, win: 0, loss: 0 }
};

// =========================================================================================
// ENGINE DỰ ĐOÁN BÁM CẦU (CHUYÊN BẮT XU HƯỚNG) - ĐÃ ĐƯỢC NÂNG CẤP
// =========================================================================================
class TrendFollowerPredictor {
    
    // Hàm chính dự đoán theo xu hướng
    predict(sessionId, history) {
        if (history.length < 10) {
            // Chưa đủ dữ liệu thì random có phân tích nhẹ
            const lastResult = history[history.length - 1]?.result || 'Tài';
            const random = Math.random();
            
            // Thiên về bám theo kết quả gần nhất khi mới bắt đầu
            let prediction;
            if (random < 0.6) {
                prediction = lastResult; // 60% bám theo cầu
            } else {
                prediction = lastResult === "Tài" ? "Xỉu" : "Tài"; // 40% đảo
            }
            
            console.log(`🎲 [Khởi tạo] Bám cầu ${prediction} (dựa trên ${lastResult})`);
            
            return {
                phien: sessionId,
                ketqua: prediction,
                do_tin_cay: '65%'
            };
        }
        
        // Lấy các thông số phân tích
        const analysis = this.analyzeTrend(history);
        
        // Quyết định dựa trên phân tích xu hướng
        let prediction;
        let confidence;
        
        // =================================================================
        // NÂNG CẤP: BỔ SUNG 3 XU HƯỚNG MỚI (Ưu tiên cao nhất)
        // =================================================================
        if (analysis.isCauBet) {
            // 1. Cầu Bệt / Cầu Rồng: Dây dài tuyệt đối bám đuôi không được bẻ
            prediction = analysis.cauBetPrediction;
            // Độ tin cậy tăng dần theo độ dài của cầu bệt (tối đa 98%)
            confidence = Math.min(98, 80 + (analysis.chainLength - 3) * 5);
            console.log(`🐉 [CẦU BỆT/RỒNG] Bám bệt ${prediction} (Dây dài khủng: ${analysis.chainLength} tay liên tiếp)`);
        } 
        else if (analysis.isPingPong && analysis.pingpongLength >= 4) {
            // 2. Cầu Ping Pong 1-1: Nhịp lật liên tục chuẩn xác
            prediction = analysis.pingPongPrediction;
            // Tin cậy cao khi nhịp ping pong ổn định
            confidence = Math.min(92, 75 + (analysis.pingpongLength - 3) * 4);
            console.log(`🏓 [PING PONG 1-1] Lật sang ${prediction} (Đã chạy nhịp chéo: ${analysis.pingpongLength} tay)`);
        }
        else if (analysis.isCauNghieng) {
            // 3. Cầu Nghiêng: Xu hướng thiên hẳn về 1 cửa trong chu kỳ dài
            prediction = analysis.cauNghiengPrediction;
            confidence = Math.min(88, 70 + (analysis.nghiengRatio * 20)); // Ratio càng lớn tin cậy càng cao
            console.log(`📐 [CẦU NGHIÊNG] Đánh theo vế nghiêng ${prediction} (Tỉ lệ áp đảo > 70% trong chu kỳ)`);
        }
        // =================================================================
        // GIỮ NGUYÊN TOÀN BỘ LOGIC CŨ BÊN DƯỚI ĐỂ ĐẢM BẢO KHÔNG MẤT THUẬT TOÁN
        // =================================================================
        else if (analysis.strongTrend) {
            // Xu hướng mạnh -> bám theo cầu
            prediction = analysis.trend;
            confidence = Math.min(92, 75 + analysis.trendStrength * 15);
            console.log(`🎲 [Cầu mạnh] Bám theo ${prediction} (độ mạnh: ${analysis.trendStrength.toFixed(2)})`);
        } 
        else if (analysis.pattern) {
            // Có pattern đặc biệt
            prediction = analysis.pattern.prediction;
            confidence = analysis.pattern.confidence;
            console.log(`🎲 [Pattern] ${analysis.pattern.name} -> ${prediction}`);
        }
        else if (analysis.cauCheo) {
            // Cầu chéo (xen kẽ) cũ
            prediction = analysis.cauCheo;
            confidence = 72;
            console.log(`🎲 [Cầu chéo cũ] Xen kẽ ${prediction}`);
        }
        else if (analysis.reversal) {
            // Sắp đảo cầu
            prediction = analysis.reversal;
            confidence = 68;
            console.log(`🎲 [Đảo cầu] Chuẩn bị đảo sang ${prediction}`);
        }
        else {
            // Không rõ xu hướng -> bám theo cầu ngắn hạn
            prediction = analysis.shortTermTrend;
            confidence = 65;
            console.log(`🎲 [Cầu ngắn] Bám ${prediction}`);
        }
        
        return {
            phien: sessionId,
            ketqua: prediction,
            do_tin_cay: Math.round(confidence) + '%'
        };
    }
    
    // Phân tích xu hướng chi tiết
    analyzeTrend(history) {
        const results = history.map(h => h.result);
        const lastResult = results[results.length - 1];
        const secondLast = results[results.length - 2];
        const thirdLast = results[results.length - 3];
        
        // ====== 1. PHÂN TÍCH CẦU DÀI (XU HƯỚNG CHÍNH) ======
        const last10 = results.slice(-10);
        const taiCount10 = last10.filter(r => r === 'Tài').length;
        const xiuCount10 = 10 - taiCount10;
        
        // Xu hướng chính 10 phiên
        const mainTrend = taiCount10 > xiuCount10 ? 'Tài' : 'Xỉu';
        const mainTrendStrength = Math.abs(taiCount10 - xiuCount10) / 10;
        
        // ====== 2. PHÂN TÍCH CẦU NGẮN (5 PHIÊN GẦN NHẤT) ======
        const last5 = results.slice(-5);
        const taiCount5 = last5.filter(r => r === 'Tài').length;
        const xiuCount5 = 5 - taiCount5;
        
        const shortTermTrend = taiCount5 > xiuCount5 ? 'Tài' : 'Xỉu';
        const shortTermStrength = Math.abs(taiCount5 - xiuCount5) / 5;
        
        // ====== 3. PHÁT HIỆN CẦU DÂY ======
        let chainLength = 1;
        for (let i = results.length - 2; i >= 0; i--) {
            if (results[i] === lastResult) {
                chainLength++;
            } else {
                break;
            }
        }
        
        // ====== 4. PHÁT HIỆN CẦU CHÉO (1-1) TỪ THUẬT TOÁN CŨ ======
        let isCauCheo = true;
        for (let i = results.length - 1; i >= Math.max(0, results.length - 6); i--) {
            if (i > 0 && results[i] === results[i-1]) {
                isCauCheo = false;
                break;
            }
        }
        
        // ====== 5. PHÁT HIỆN PATTERN ĐẶC BIỆT ======
        const pattern = this.detectPattern(results);
        
        // ====== 6. XÁC ĐỊNH XU HƯỚNG MẠNH ======
        const strongTrend = (chainLength >= 3) || (shortTermStrength > 0.7) || (mainTrendStrength > 0.6);
        
        // ====== 7. DỰ ĐOÁN ĐẢO CẦU ======
        let reversal = null;
        if (chainLength >= 4) {
            // Dây dài 4+ chuẩn bị đảo (Thuật toán cũ)
            reversal = lastResult === 'Tài' ? 'Xỉu' : 'Tài';
        } else if (shortTermStrength > 0.8 && chainLength >= 2) {
            // Áp đảo quá mức
            reversal = lastResult === 'Tài' ? 'Xỉu' : 'Tài';
        }
        
        // ====== 8. CẦU CHÉO CŨ ======
        const cauCheo = isCauCheo ? (lastResult === 'Tài' ? 'Xỉu' : 'Tài') : null;

        // =====================================================================
        // CÁC THUẬT TOÁN NÂNG CẤP MỚI
        // =====================================================================
        
        // ====== 9. NÂNG CẤP: CẦU BỆT / CẦU RỒNG ======
        // Dây giống nhau kéo dài từ 4 tay trở lên. Tuyệt đối bám bệt không bẻ.
        let isCauBet = chainLength >= 4; 
        let cauBetPrediction = isCauBet ? lastResult : null;

        // ====== 10. NÂNG CẤP: PING PONG 1-1 CHUẨN XÁC ======
        // Đếm chính xác số nhịp xen kẽ liên tục (T-X-T-X...) thay vì chỉ fix cứng 6 phiên
        let pingpongLength = 1;
        for (let i = results.length - 1; i > 0; i--) {
            if (results[i] !== results[i-1]) {
                pingpongLength++;
            } else {
                break;
            }
        }
        let isPingPong = pingpongLength >= 3; 
        let pingPongPrediction = isPingPong ? (lastResult === 'Tài' ? 'Xỉu' : 'Tài') : null;

        // ====== 11. NÂNG CẤP: CẦU NGHIÊNG 1 BÊN ======
        // Quét 20 phiên gần nhất, nếu tỉ lệ một cửa >= 70% thì tính là cầu nghiêng
        const windowSize = Math.min(20, results.length);
        const recentWindow = results.slice(-windowSize);
        const taiInWindow = recentWindow.filter(r => r === 'Tài').length;
        const xiuInWindow = windowSize - taiInWindow;
        
        let isCauNghieng = false;
        let cauNghiengPrediction = null;
        let nghiengRatio = 0;
        
        if (windowSize >= 10) { // Cần ít nhất 10 phiên để đánh giá độ nghiêng
            if (taiInWindow / windowSize >= 0.7) { 
                isCauNghieng = true;
                cauNghiengPrediction = 'Tài';
                nghiengRatio = taiInWindow / windowSize;
            } else if (xiuInWindow / windowSize >= 0.7) {
                isCauNghieng = true;
                cauNghiengPrediction = 'Xỉu';
                nghiengRatio = xiuInWindow / windowSize;
            }
        }

        return {
            trend: mainTrend,
            trendStrength: mainTrendStrength,
            shortTermTrend: shortTermTrend,
            shortTermStrength: shortTermStrength,
            chainLength: chainLength,
            isCauCheo: isCauCheo,
            cauCheo: cauCheo,
            pattern: pattern,
            strongTrend: strongTrend,
            reversal: reversal,
            lastResult: lastResult,
            // Export dữ liệu nâng cấp mới:
            isCauBet: isCauBet,
            cauBetPrediction: cauBetPrediction,
            pingpongLength: pingpongLength,
            isPingPong: isPingPong,
            pingPongPrediction: pingPongPrediction,
            isCauNghieng: isCauNghieng,
            cauNghiengPrediction: cauNghiengPrediction,
            nghiengRatio: nghiengRatio
        };
    }
    
    // Phát hiện các pattern đặc biệt
    detectPattern(results) {
        if (results.length < 5) return null;
        
        const last5 = results.slice(-5);
        const last4 = results.slice(-4);
        const last3 = results.slice(-3);
        
        // Pattern 3 Tài - 3 Xỉu (cầu 3 nhịp)
        if (last3.every(r => r === 'Tài') && results[results.length - 4] === 'Xỉu') {
            return {
                name: 'Cầu 3 Tài',
                prediction: 'Tài',
                confidence: 75
            };
        }
        if (last3.every(r => r === 'Xỉu') && results[results.length - 4] === 'Tài') {
            return {
                name: 'Cầu 3 Xỉu',
                prediction: 'Xỉu',
                confidence: 75
            };
        }
        
        // Pattern 2-2-2 (cầu 2 nhịp đều)
        if (last4[0] === last4[1] && last4[2] === last4[3] && last4[1] !== last4[2]) {
            return {
                name: 'Cầu 2-2',
                prediction: last4[3] === 'Tài' ? 'Xỉu' : 'Tài',
                confidence: 70
            };
        }
        
        // Pattern 1-2-3 (tăng dần)
        if (last5[0] !== last5[1] && last5[1] !== last5[2] && last5[2] !== last5[3] && last5[3] !== last5[4]) {
            return {
                name: 'Cầu lộn xộn',
                prediction: last5[4] === 'Tài' ? 'Xỉu' : 'Tài',
                confidence: 60
            };
        }

        // =================================================
        // NÂNG CẤP: BỔ SUNG CÁC PATTERN MỚI THƯỜNG GẶP
        // =================================================
        
        // Pattern 2-1-2 (VD: Tài-Tài-Xỉu-Tài-Tài) -> Bắt bẻ nhịp về Xỉu
        if (last5[0] === last5[1] && last5[1] !== last5[2] && last5[2] !== last5[3] && last5[3] === last5[4] && last5[0] === last5[4]) {
            return {
                name: 'Cầu 2-1-2 bẻ nhịp',
                prediction: last5[4] === 'Tài' ? 'Xỉu' : 'Tài',
                confidence: 78
            };
        }

        // Pattern Hồi Mã Thương (4 tay giống nhau, bẻ 1 tay, tay sau lặp lại tay cũ)
        // VD: Tài-Tài-Tài-Tài - Xỉu -> Bắt Tài (Hồi mã)
        if (results.length >= 6) {
            const last6 = results.slice(-6);
            if (last6[0] === last6[1] && last6[1] === last6[2] && last6[2] === last6[3] && last6[3] !== last6[4] && last6[4] === last5[4]) { // Đây là tay bẻ
                 return {
                    name: 'Cầu Hồi Mã Thương',
                    prediction: last6[0], // Hồi lại màu của dây 4
                    confidence: 80
                 };
            }
        }
        
        return null;
    }
}

const predictor = new TrendFollowerPredictor();

// =========================================================================================
// ĐỒNG BỘ DỮ LIỆU (GIỮ NGUYÊN)
// =========================================================================================
async function syncData() {
    try {
        const res = await fetch(API_URL);
        const data = await res.json();
        
        if (data?.list) {
            const newHistory = data.list.map(item => ({
                session: Number(item.id),
                result: item.resultTruyenThong === 'TAI' ? 'Tài' : 'Xỉu'
            })).reverse();

            const latest = newHistory[newHistory.length - 1];
            
            // Kiểm tra kết quả của dự đoán cũ khi phiên đó đã có kết quả thật
            if (APP_STATE.lastPrediction && APP_STATE.lastPrediction.phien === latest.session) {
                APP_STATE.stats.total++;
                if (APP_STATE.lastPrediction.ketqua === latest.result) {
                    APP_STATE.stats.win++;
                    console.log(`✅ THẮNG ${latest.session}: ${APP_STATE.lastPrediction.ketqua}`);
                } else {
                    APP_STATE.stats.loss++;
                    console.log(`❌ THUA ${latest.session}: ${APP_STATE.lastPrediction.ketqua} vs ${latest.result}`);
                }
                
                const wr = (APP_STATE.stats.win / APP_STATE.stats.total * 100).toFixed(2);
                console.log(`📊 WINRATE: ${wr}% (${APP_STATE.stats.win}/${APP_STATE.stats.total})`);
                console.log('---');
                
                // Xoá dự đoán cũ sau khi đã tính xong
                APP_STATE.lastPrediction = null;
            }

            APP_STATE.history = newHistory;
            
            // In phân tích cầu hiện tại (debug)
            if (newHistory.length >= 5) {
                const analysis = predictor.analyzeTrend(newHistory);
                console.log(`📈 Phân tích cầu: Dài ${analysis.chainLength} | Xu hướng ${analysis.trend} (${Math.round(analysis.trendStrength*100)}%) | Cầu chéo: ${analysis.isCauCheo ? 'Có' : 'Không'}`);
            }
        }
    } catch (e) {
        console.error("Lỗi sync:", e.message);
    }
}

setInterval(syncData, 5000);

// =========================================================================================
// API (GIỮ NGUYÊN JSON)
// =========================================================================================
app.get('/', async (req, res) => {
    await syncData();
    
    const last = APP_STATE.history[APP_STATE.history.length - 1];
    const nextId = last ? last.session + 1 : 1;
    
    // Kiểm tra nếu đã có dự đoán cho phiên tiếp theo thì dùng lại, không tạo mới
    if (!APP_STATE.lastPrediction || APP_STATE.lastPrediction.phien !== nextId) {
        APP_STATE.lastPrediction = predictor.predict(nextId, APP_STATE.history);
    }
    
    const pred = APP_STATE.lastPrediction;

    const winRate = APP_STATE.stats.total > 0 
        ? (APP_STATE.stats.win / APP_STATE.stats.total * 100).toFixed(2)
        : "0";

    res.json({
        "phien_truoc": last?.session || 0,
        "ketqua_truoc": last?.result || "",
        "phien_sau": nextId,
        "du_doan": pred.ketqua,
        "do_tin_cay": pred.do_tin_cay,
        "thong_ke": {
            "thang": APP_STATE.stats.win,
            "thua": APP_STATE.stats.loss,
            "tong": APP_STATE.stats.total,
            "winrate": winRate + "%"
        }
    });
});

// Reset stats
app.get('/reset', (req, res) => {
    APP_STATE.stats = { total: 0, win: 0, loss: 0 };
    res.json({ message: "Reset thống kê thành công" });
});

app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));

app.listen(PORT, '0.0.0.0', () => {
    console.log(`🎲 TREND FOLLOWER - PORT ${PORT}`);
    console.log(`Thuật toán: Bám cầu thông minh (phân tích xu hướng, cầu bệt rồng, ping pong 1-1, cầu nghiêng và pattern)`);
    syncData();
});