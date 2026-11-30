// ==========================================
// 1. IMPORT FIREBASE DAN FIRESTORE
// ==========================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  getDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import QRCode from "https://esm.sh/qrcode@1.5.3";

// ==========================================
// 2. KONFIGURASI FIREBASE 1 (UNTUK CRUD MENU)
// Project: rpl2528-720aa
// ==========================================
const firebaseConfigMenu = {
  apiKey: "AIzaSyA9Y7W9t_3MFRj4oRybnr8MuUU8IiVC1b0",
  authDomain: "rpl2528-720aa.firebaseapp.com",
  projectId: "rpl2528-720aa",
  storageBucket: "rpl2528-720aa.firebasestorage.app",
  messagingSenderId: "715967831691",
  appId: "1:715967831691:web:475f2e70041657c2bd3e8e"
};

// ==========================================
// 3. KONFIGURASI FIREBASE 2 (UNTUK KASIR & QR)
// Project: rpl25-b6db4
// ==========================================
const firebaseConfigKasir = {
  apiKey: "AIzaSyA6I1Tvw61wzc6-2MVmcWXfZ17IwDYj7u4",
  authDomain: "rpl25-b6db4.firebaseapp.com",
  projectId: "rpl25-b6db4",
  storageBucket: "rpl25-b6db4.firebasestorage.app",
  messagingSenderId: "643920833293",
  appId: "1:643920833293:web:f5ac7fdc746e4e410d5e44"
};

// ==========================================
// 4. INISIALISASI KEDUA FIREBASE
// ==========================================
const appMenu = initializeApp(firebaseConfigMenu, "appMenu");
const dbMenu = getFirestore(appMenu);

const appKasir = initializeApp(firebaseConfigKasir, "appKasir");
const dbKasir = getFirestore(appKasir);

// ==========================================
// 5. KONDISI APLIKASI
// ==========================================
let totalHarga = 0;
let saldoKasir = 0;
let trxIdSekarang = "";
let unsubscribeListener = null;
let suaraDiaktifkan = false;
let gambarBase64Sementara = "";

// ==========================================
// 6. AKTIFKAN SUARA & UCAPAN
// ==========================================
function aktifkanSuara() {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.resume();
  suaraDiaktifkan = true;
}

function suaraKasir(teks) {
  if (!("speechSynthesis" in window) || !suaraDiaktifkan) return;
  window.speechSynthesis.cancel();
  const ucapan = new SpeechSynthesisUtterance(teks);
  const daftarSuara = window.speechSynthesis.getVoices();
  const suaraIndonesia = daftarSuara.find(voice => voice.lang.toLowerCase().startsWith("id"));
  if (suaraIndonesia) ucapan.voice = suaraIndonesia;
  ucapan.lang = "id-ID";
  ucapan.rate = 0.75;
  ucapan.pitch = 1;
  ucapan.volume = 1;
  window.speechSynthesis.speak(ucapan);
}

function ubahIdMenjadiSuara(id) {
  return id.replace("TRX-", "T R X ").split("").join(" ").trim();
}

// ==========================================
// 7. MEMUAT & MENYIMPAN SALDO DARI FIRESTORE
// ==========================================
async function muatSaldoKasir() {
  try {
    const refSaldo = doc(dbKasir, "pengaturan", "saldo_kasir");
    const docSnap = await getDoc(refSaldo);
    if (docSnap.exists()) {
      saldoKasir = docSnap.data().jumlah || 0;
    } else {
      await setDoc(refSaldo, { jumlah: 0 });
      saldoKasir = 0;
    }
    document.getElementById("saldo-kasir").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;
    document.getElementById("total-pemasukan").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;
  } catch (error) {
    console.error("Gagal memuat saldo:", error);
  }
}

async function notifikasiPembayaran(total, idTransaksi) {
  const lama = document.getElementById("notifikasi-kasir");
  if (lama) lama.remove();

  const notifikasi = document.createElement("div");
  notifikasi.id = "notifikasi-kasir";
  notifikasi.innerHTML = `
    <div style="font-size:40px;">✅</div>
    <h3>PEMBAYARAN BERHASIL!</h3>
    <p>Saldo masuk:</p>
    <h2>Rp. ${Number(total).toLocaleString("id-ID")}</h2>
    <p>ID Transaksi:</p>
    <h3>${idTransaksi}</h3>
    <p>Status: <b>LUNAS</b></p>
  `;
  notifikasi.style.cssText = `
    position: fixed; top: 20px; left: 5%; width: 90%; box-sizing: border-box;
    background: #d4edda; color: #155724; padding: 20px; border-radius: 15px;
    text-align: center; z-index: 99999; box-shadow: 0 4px 15px rgba(0,0,0,0.2);
    font-family: Arial, sans-serif;
  `;
  document.body.appendChild(notifikasi);

  // Tambah saldo dan simpan permanen ke Firestore
  saldoKasir += Number(total);
  try {
    const refSaldo = doc(dbKasir, "pengaturan", "saldo_kasir");
    await setDoc(refSaldo, { jumlah: saldoKasir });
  } catch (error) {
    console.error("Gagal menyimpan saldo ke database:", error);
  }

  document.getElementById("saldo-kasir").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;
  document.getElementById("total-pemasukan").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;

  const nominalSuara = Number(total).toLocaleString("id-ID");
  const idSuara = ubahIdMenjadiSuara(idTransaksi);
  suaraKasir(`Pembayaran berhasil. Uang masuk sebesar ${nominalSuara} rupiah. ID transaksi ${idSuara}. Terima kasih.`);

  setTimeout(() => { notifikasi.remove(); }, 5000);
}

// ==========================================
// 8. REALTIME LISTENER MENU
// ==========================================
function muatMenuRealtime() {
  const menuGrid = document.getElementById("menu-grid");
  
  onSnapshot(collection(dbMenu, "menu"), (snapshot) => {
    menuGrid.innerHTML = "";
    
    if (snapshot.empty) {
      menuGrid.innerHTML = `<p style="grid-column: span 2; text-align:center; color:#71808a;">Belum ada menu tersedia. Silakan tambah menu.</p>`;
      return;
    }

    snapshot.forEach((docSnap) => {
      const item = docSnap.data();
      const id = docSnap.id;

      const card = document.createElement("div");
      card.className = "menu-card";
      card.innerHTML = `
        <img src="${item.gambar || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400'}" alt="${item.nama}">
        <h3>${item.nama}</h3>
        <p>Rp${Number(item.harga).toLocaleString("id-ID")}</p>
        <p style="font-size:11px; color:#555; margin: 0 8px 4px;">Stok: <b>${item.stok}</b></p>
        <div style="display:flex; gap:4px; margin: 0 8px 6px;">
          <button style="flex:2; padding:6px; font-size:11px; cursor:pointer;" onclick="tambahKeKeranjang('${item.nama}', ${item.harga})">+ Tambah</button>
          <button style="flex:1; background:#f0ad4e; color:white; border:none; border-radius:8px; font-size:10px; cursor:pointer;" onclick="bukaFormEdit('${id}', '${item.nama}', ${item.harga}, ${item.stok}, '${item.gambar || ''}')">Edit</button>
          <button style="flex:1; background:#d9534f; color:white; border:none; border-radius:8px; font-size:10px; cursor:pointer;" onclick="hapusMenu('${id}')">Hapus</button>
        </div>
      `;
      menuGrid.appendChild(card);
    });
  });
}

// ==========================================
// 9. FUNGSI CRUD MENU & FILE GAMBAR
// ==========================================
window.bukaFormTambah = function() {
  document.getElementById("modal-title").innerText = "Tambah Menu Baru";
  document.getElementById("edit-menu-id").value = "";
  document.getElementById("input-nama").value = "";
  document.getElementById("input-harga").value = "";
  document.getElementById("input-stok").value = "";
  document.getElementById("input-file-gambar").value = "";
  gambarBase64Sementara = "";
  document.getElementById("modal-menu").classList.remove("hidden");
}

window.bukaFormEdit = function(id, nama, harga, stok, gambarLama) {
  document.getElementById("modal-title").innerText = "Edit Menu";
  document.getElementById("edit-menu-id").value = id;
  document.getElementById("input-nama").value = nama;
  document.getElementById("input-harga").value = harga;
  document.getElementById("input-stok").value = stok;
  document.getElementById("input-file-gambar").value = "";
  gambarBase64Sementara = gambarLama || "";
  document.getElementById("modal-menu").classList.remove("hidden");
}

window.tutupFormModal = function() {
  document.getElementById("modal-menu").classList.add("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  muatSaldoKasir();
  muatMenuRealtime();

  const inputFile = document.getElementById("input-file-gambar");
  if (inputFile) {
    inputFile.addEventListener("change", function(event) {
      const file = event.target.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
          gambarBase64Sementara = e.target.result;
        };
        reader.readAsDataURL(file);
      }
    });
  }
});

window.simpanMenu = async function() {
  const id = document.getElementById("edit-menu-id").value;
  const nama = document.getElementById("input-nama").value;
  const harga = Number(document.getElementById("input-harga").value);
  const stok = Number(document.getElementById("input-stok").value);
  const gambar = gambarBase64Sementara || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400';

  if (!nama || !harga || stok < 0) {
    alert("Mohon isi nama, harga, dan stok dengan benar!");
    return;
  }

  try {
    if (id) {
      await updateDoc(doc(dbMenu, "menu", id), { nama, harga, stok, gambar });
    } else {
      const newId = "MENU-" + Date.now();
      await setDoc(doc(dbMenu, "menu", newId), { nama, harga, stok, gambar });
    }
    tutupFormModal();
  } catch (error) {
    console.error("Gagal menyimpan menu:", error);
    alert("Terjadi kesalahan saat menyimpan menu.");
  }
}

window.hapusMenu = async function(id) {
  if (confirm("Apakah Anda yakin ingin menghapus menu ini?")) {
    try {
      await deleteDoc(doc(dbMenu, "menu", id));
    } catch (error) {
      console.error("Gagal menghapus menu:", error);
    }
  }
}

// ==========================================
// 10. KERANJANG & TRANSAKSI QR
// ==========================================
window.tambahKeKeranjang = function(nama, harga) {
  totalHarga += Number(harga);
  document.getElementById("total-harga").innerText = `Rp. ${totalHarga.toLocaleString("id-ID")}`;
  document.getElementById("btn-bayar").disabled = false;
};

window.resetKeranjang = function() {
  totalHarga = 0;
  document.getElementById("total-harga").innerText = "Rp. 0";
  document.getElementById("btn-bayar").disabled = true;
  document.getElementById("qr-section").classList.add("hidden");
  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }
  trxIdSekarang = "";
};

window.buatTransaksiQR = async function() {
  aktifkanSuara();
  if (totalHarga === 0) return;

  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }

  trxIdSekarang = "TRX-" + Math.floor(1000 + Math.random() * 9000);
  document.getElementById("tx-id-display").innerText = trxIdSekarang;
  document.getElementById("qr-section").classList.remove("hidden");
  document.getElementById("status-box").className = "status-box status-pending";
  document.getElementById("status-teks").innerText = "Menunggu pembayaran...";
  document.getElementById("qr-canvas").style.opacity = 1;

  const elemenCanvas = document.getElementById("qr-canvas");
  try {
    await QRCode.toCanvas(elemenCanvas, trxIdSekarang, { width: 140, margin: 1 });
  } catch (error) {
    console.log("Gagal membuat QR Code:", error);
    return;
  }

  const refTrx = doc(dbKasir, "transaksi", trxIdSekarang);
  try {
    await setDoc(refTrx, {
      total: totalHarga,
      status: "takterbayar",
      waktuBuat: Date.now()
    });
  } catch (error) {
    console.log("Gagal menyimpan transaksi:", error);
    return;
  }

  listenStatusPembayaran(trxIdSekarang);
};

function listenStatusPembayaran(trxId) {
  const refTrx = doc(dbKasir, "transaksi", trxId);
  unsubscribeListener = onSnapshot(refTrx, (docSnapshot) => {
    if (!docSnapshot.exists()) return;
    const dataTransaksi = docSnapshot.data();

    if (dataTransaksi.status === "terbayar") {
      document.getElementById("status-box").className = "status-box status-success";
      document.getElementById("status-teks").innerText = "🥳 LUNAS";
      document.getElementById("qr-canvas").style.opacity = "0.2";

      notifikasiPembayaran(dataTransaksi.total, trxId);

      if (unsubscribeListener) {
        unsubscribeListener();
        unsubscribeListener = null;
      }
    }
  }, (error) => {
    console.log("Gagal memantau pembayaran:", error);
  });
}