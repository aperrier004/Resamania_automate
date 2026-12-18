import { test } from '@playwright/test';

/**
 * 1. CONFIGURATION DU PLANNING
 * Index : 0=Dimanche, 1=Lundi, ..., 6=Samedi
 */
const MY_SCHEDULE: { [key: number]: { name: string, time: string }[] } = {
  0: [{ name: "LM Core", time: "11:00" }],  
  1: [{ name: "Body Sculpt", time: "12:15" }, { name: "LM Core", time: "19:15" }],
  2: [{ name: "Body Sculpt", time: "13:00" }, { name: "100% fessiers", time: "18:30" }],
  4: [{ name: "Fitness Hyrox", time: "12:15" }, { name: "100% Abdos", time: "18:15" }, { name: "Cardio sculpt", time: "18:45" }],
  5: [{ name: "Yoga Vinyasa niveau avancé", time: "12:15" }, { name: "Yoga Vinyasa niveau avancé", time: "18:15" }],
  6: [{ name: "Yoga Vinyasa niveau avancé", time: "13:30" }, { name: "Méditation", time: "14:30" }],
};

// Fonction pour attendre un temps aléatoire entre deux bornes (en ms)
const randomWait = (min: number, max: number) => 
  new Promise(resolve => setTimeout(resolve, Math.floor(Math.random() * (max - min + 1) + min)));

test('Inscription Automatique Sport J+8', async ({ page }) => {
  test.setTimeout(180000);

  // Sécurité : ne jamais exécuter avant 19h20 heure de Paris (sauf lancement manuel)
  const nowParis = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const currentMinutes = nowParis.getHours() * 60 + nowParis.getMinutes();
  const minAllowedMinutes = 19 * 60 + 20; // 19h20

  if (process.env.GITHUB_EVENT_NAME === 'schedule' && currentMinutes < minAllowedMinutes) {
    console.log(`⏸️ Trop tôt (${nowParis.toLocaleTimeString('fr-FR')}). Attente du créneau après 19h20.`);
    return;
  }
	
  // --- CONFIGURATION "HUMAINE" ---
  // On définit une taille d'écran standard
  await page.setViewportSize({ width: 1920, height: 1080 });
  
  // On change l'identité du navigateur pour ne pas dire "Playwright"
  await page.context().setExtraHTTPHeaders({
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
  });
  
  // --- PRÉPARATION DE LA DATE CIBLE (J+8) ---
  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + 8);
  const isoDate = targetDate.toLocaleDateString('en-CA'); // Format YYYY-MM-DD en heure locale
  const dayOfWeek = targetDate.getDay(); 
  const daysFrench = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

  const coursesToBook = MY_SCHEDULE[dayOfWeek];

  console.log(`🚀 Lancement du bot pour le ${daysFrench[dayOfWeek]} ${targetDate.toLocaleDateString('fr-FR')}`);

  if (!coursesToBook || coursesToBook.length === 0) {
    console.log("ℹ️ Aucun cours configuré pour ce jour-là.");
    return;
  }

  // --- 2. CONNEXION ---
  await page.goto('https://member.resamania.com/lscfitnforme/login');
  await page.fill('#login_step_login_username', process.env.USER_EMAIL!);
  await randomWait(1000, 3000); // Attend entre 1 et 3 secondes
  await page.click('#login_step_login_submit');
  
  await page.waitForSelector('#_password', { state: 'visible' });
  await page.fill('#_password', process.env.USER_PASSWORD!);
  await randomWait(1000, 3000); // Attend entre 1 et 3 secondes
  await page.click('#submit');
  
  await page.waitForLoadState('networkidle');
  console.log("✅ Connexion réussie !");

  // --- 3. BOUCLE SUR LES COURS DU JOUR ---
  for (const courseConfig of coursesToBook) {
    console.log(`\n🔍 Tentative pour : ${courseConfig.name} à ${courseConfig.time}`);
    
    const targetUrl = `https://member.resamania.com/lscfitnforme/planning?club=%2Flscfitnforme%2Fclubs%2F985&startedAt=${isoDate}`;
    
    let isBooked = false;
    const maxRetries = 3; // Maximum 3 essais par cours

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      console.log(`🔄 Essai ${attempt}/${maxRetries} pour ${courseConfig.name}...`);
      await page.goto(targetUrl);
      await page.waitForLoadState('networkidle');

      // Identification de la carte spécifique au cours
      const courseCard = page.locator('.MuiPaper-root')
                             .filter({ hasText: courseConfig.time })
                             .filter({ hasText: new RegExp(courseConfig.name, 'i') })
                             .first();

      if (await courseCard.isVisible()) {
        const targetButton = courseCard.getByRole('button', { name: /inscrire/i });

        if (await targetButton.isVisible()) {
          const btnText = await targetButton.innerText();

          if (btnText.toUpperCase().includes("DÉSINSCRIRE")) {
            console.log(`ℹ️ Déjà inscrit à ${courseConfig.name}.`);
            isBooked = true;
            break;
          }

          // Clic sur le bouton d'inscription de la carte
          await randomWait(1000, 3000); // Attend entre 1 et 3 secondes
          await targetButton.click({ force: true });

          // Gestion de la modale de confirmation finale
          const confirmBtn = page.locator('button').filter({ hasText: /CONFIRMER|S'INSCRIRE|VALIDER/i }).last();
          
          try {
            await confirmBtn.waitFor({ state: 'visible', timeout: 5000 });
            await randomWait(1000, 3000); // Attend entre 1 et 3 secondes
            await confirmBtn.click();
            console.log(`🎉 SUCCÈS : Inscription validée pour ${courseConfig.name} !`);
            isBooked = true;
            break; // Sort de la boucle 'for' pour passer au cours suivant
          } catch (e) {
            console.log("⚠️ Modale de confirmation non détectée.");
          }
        }
      }
      
      // On attend 2 secondes avant l'essai suivant (sauf après le dernier essai)
      if (attempt < maxRetries) {
        console.log("⏳ Cours ou bouton non disponible, nouvel essai dans 2s...");
        await page.waitForTimeout(2000);
      }
    }

    if (!isBooked) {
      console.log(`⏭️ ${courseConfig.name} introuvable ou indisponible après ${maxRetries} essais. On passe au suivant.`);
    }
  }
});
