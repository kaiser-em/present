# Le pont JavaScript -> Java est appelé par réflexion depuis la WebView.
-keepclassmembers class net.present.app.MainActivity$Bridge {
    public *;
}
