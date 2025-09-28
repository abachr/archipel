(function(){
	var entSel=document.getElementById('id_entite');
	var clsSel=document.getElementById('id_classe');
	
	function loadClasses(){
		var eid=entSel.value;
		console.log('Chargement des classes pour entité:', eid);
		clsSel.innerHTML='<option value="">-- toutes --</option>';
		if(!eid){ 
			console.log('Aucune entité sélectionnée');
			return; 
		}
		
		console.log('Requête AJAX vers:', '/correspondant/associer-documents/classes?id_entite='+encodeURIComponent(eid));
		fetch('/correspondant/associer-documents/classes?id_entite='+encodeURIComponent(eid))
			.then(function(r){ 
				console.log('Réponse reçue:', r.status);
				if(!r.ok) throw new Error('Erreur de chargement: ' + r.status);
				return r.json(); 
			})
			.then(function(rows){
				console.log('Classes reçues:', rows);
				rows.forEach(function(c){
					var opt=document.createElement('option');
					opt.value=c.id_classe;
					opt.textContent=c.code_classe+' - '+c.intitule;
					clsSel.appendChild(opt);
				});
				console.log('Classes ajoutées au menu');
			})
			.catch(function(err){
				console.error('Erreur lors du chargement des classes:', err);
				clsSel.innerHTML='<option value="">-- Erreur de chargement --</option>';
			});
	}
	
	console.log('Ajout de l\'événement change sur:', entSel);
	entSel.addEventListener('change', function(){
		console.log('Changement d\'entité détecté');
		loadClasses();
	});
	
	// Test initial
	console.log('Valeur initiale de l\'entité:', entSel.value);
	if(entSel.value) {
		console.log('Chargement initial des classes');
		loadClasses();
	}
})();
