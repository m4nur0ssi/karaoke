PROCÉDURE D'INSTALLATION SUR NAS SYNOLOGY (DS211) :

Option A : Via Web Station (RECOMMANDÉ)
1. Copiez les fichiers (index.html, style.css, script.js) dans le dossier "/web/quiz" de votre NAS.
2. Activez "Web Station" dans le centre de paquets si ce n'est pas déjà fait.
3. Accédez à l'app depuis votre iPad via : http://[IP_DU_NAS]/quiz

Option B : Via Node.js (Si vous préférez lancer un process)
1. Copiez tous les fichiers dans un dossier sur le NAS (ex: /volume1/homes/admin/quiz).
2. SSH sur le NAS ou utilisez le planificateur de tâches.
3. Lancez la commande : node server.js
4. L'app sera accessible sur : http://[IP_DU_NAS]:8080

NOTES :
- L'application est 100% statique, elle ne nécessite pas de base de données.
- Elle utilise l'API iTunes (Internet requis sur l'iPad pour le son et les jaquettes).
- L'iPad 12.9" est parfait pour le rendu CSS "2026".
